package com.spoticola.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Actualización de la app sin reinstalar: consulta {servidor}/api/app/version, descarga el APK nuevo
 * y lo instala encima. Detecta una versión nueva por número de versión o porque el APK del servidor
 * cambió (huella SHA-256 distinta a la instalada). En Android 12+ se instala sin preguntar.
 */
final class Updater {

    interface Listener { void onStatus(String message); }

    static final String PREFS = "spoticola";
    private static volatile boolean running = false;
    /** Se pidió el permiso "instalar apps de este origen": al volver a la app se reintenta. */
    static volatile boolean waitingPermission = false;
    private static String ownSha = null;

    private Updater() { }

    /** manual = el usuario lo pidió: avisa siempre el resultado y pregunta antes de instalar. */
    static void check(final Activity activity, final String server, final boolean manual, final Listener listener) {
        if (running) {
            if (manual) post(activity, listener, "Ya se está buscando o descargando una actualización…");
            return;
        }
        running = true;
        if (manual) post(activity, listener, "Buscando actualización en " + server + "…");
        new Thread(new Runnable() {
            @Override public void run() {
                boolean keepRunning = false;
                try {
                    final JSONObject v = new JSONObject(readText(server + "/api/app/version"));
                    final int remote = v.optInt("versionCode", 0);
                    final String sha = v.optString("sha256", "");
                    final String name = v.optString("versionName", "?");
                    final int mine = BuildConfig.VERSION_CODE;
                    if (remote <= 0) {
                        if (manual) post(activity, listener, "El servidor no tiene un APK publicado.");
                        return;
                    }
                    if (remote < mine) {
                        if (manual) post(activity, listener, "El APK del servidor (v" + name + ") es más antiguo que el instalado (v" + BuildConfig.VERSION_NAME + ").");
                        return;
                    }
                    boolean replaced = remote == mine && !sha.isEmpty() && !sha.equalsIgnoreCase(ownSha(activity));
                    if (remote == mine && !replaced) {
                        if (manual) post(activity, listener, "La app está actualizada (v" + BuildConfig.VERSION_NAME + ")");
                        return;
                    }
                    // Una actualización automática que ya falló con este mismo APK no se reintenta sola.
                    if (!manual && !sha.isEmpty() && sha.equalsIgnoreCase(prefs(activity).getString("failedSha", ""))) return;

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                            && !activity.getPackageManager().canRequestPackageInstalls()) {
                        post(activity, listener, "Hay una actualización (v" + name + "). Permití instalar apps de este origen y volvé a la app.");
                        waitingPermission = true;
                        activity.runOnUiThread(new Runnable() {
                            @Override public void run() {
                                try {
                                    activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                            Uri.parse("package:" + activity.getPackageName())));
                                } catch (Exception ignored) { }
                            }
                        });
                        return;
                    }
                    keepRunning = true;
                    if (manual) {
                        final boolean sameVersion = replaced;
                        activity.runOnUiThread(new Runnable() {
                            @Override public void run() { confirm(activity, server, v, listener, sameVersion); }
                        });
                    } else {
                        downloadAndInstall(activity, server, v, listener);
                    }
                } catch (Exception e) {
                    if (manual) post(activity, listener, "No se pudo buscar la actualización: " + e.getMessage());
                } finally {
                    if (!keepRunning) running = false;
                }
            }
        }, "updater").start();
    }

    private static void confirm(final Activity activity, final String server, final JSONObject v,
                                final Listener listener, boolean sameVersion) {
        if (activity.isFinishing()) { running = false; return; }
        new AlertDialog.Builder(activity)
                .setTitle("Actualización disponible")
                .setMessage("Instalada: v" + BuildConfig.VERSION_NAME
                        + "\nEn el servidor: v" + v.optString("versionName", "?") + (sameVersion ? " (APK reemplazado)" : "")
                        + "\n\n¿Descargar e instalar ahora?")
                .setPositiveButton("Actualizar", (d, w) -> new Thread(new Runnable() {
                    @Override public void run() { downloadAndInstall(activity, server, v, listener); }
                }, "updater").start())
                .setNegativeButton("Ahora no", (d, w) -> running = false)
                .setOnCancelListener(d -> running = false)
                .show();
    }

    private static void downloadAndInstall(Activity activity, String server, JSONObject v, Listener listener) {
        try {
            String sha = v.optString("sha256", "");
            String name = v.optString("versionName", "?");
            post(activity, listener, "Descargando actualización v" + name + "…");
            File apk = new File(activity.getCacheDir(), "update.apk");
            String got = download(activity, server + v.optString("url", "/apk"), apk, listener);
            if (!sha.isEmpty() && !sha.equalsIgnoreCase(got)) throw new Exception("el archivo descargado no coincide con el del servidor");
            post(activity, listener, "Instalando v" + name + "… la app se reabrirá sola.");
            prefs(activity).edit().putString("installingSha", sha).apply();
            install(activity, apk);
        } catch (Exception e) {
            post(activity, listener, "No se pudo actualizar: " + e.getMessage());
        } finally {
            running = false;
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static void post(Activity a, final Listener l, final String msg) {
        if (l == null) return;
        a.runOnUiThread(new Runnable() { @Override public void run() { l.onStatus(msg); } });
    }

    /** Huella del APK instalado, para notar si el del servidor cambió con el mismo número de versión. */
    private static synchronized String ownSha(Context ctx) {
        if (ownSha == null) {
            try (InputStream in = new FileInputStream(ctx.getApplicationInfo().sourceDir)) {
                ownSha = sha256(in, null, 0, null, null);
            } catch (Exception e) {
                ownSha = "";
            }
        }
        return ownSha;
    }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(60000);
        c.setUseCaches(false);
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        return c;
    }

    private static String readText(String url) throws Exception {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    /** Descarga mostrando el avance y devuelve la huella SHA-256 del archivo. */
    private static String download(Activity a, String url, File dest, Listener l) throws Exception {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
            return sha256(in, out, c.getContentLength(), a, l);
        } finally {
            c.disconnect();
        }
    }

    private static String sha256(InputStream in, OutputStream out, long total, Activity a, Listener l) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[64 * 1024];
        long done = 0;
        int lastStep = 0, n;
        while ((n = in.read(buf)) > 0) {
            md.update(buf, 0, n);
            if (out != null) out.write(buf, 0, n);
            done += n;
            if (total > 0 && a != null) {
                int step = (int) (done * 4 / total); // avisa al 25 %, 50 % y 75 %
                if (step > lastStep && step < 4) {
                    lastStep = step;
                    post(a, l, "Descargando… " + (step * 25) + " %");
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }

    private static void install(Context ctx, File apk) throws Exception {
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) {
            // Si esta app es la que se instaló a sí misma, Android 12+ no pide confirmación.
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(id);
        try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("app.apk", 0, apk.length())) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            session.fsync(out);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, id, new Intent(ctx, InstallReceiver.class), flags);
        session.commit(pi.getIntentSender());
        session.close();
    }
}
