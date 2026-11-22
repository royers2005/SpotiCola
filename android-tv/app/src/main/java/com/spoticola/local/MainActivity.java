package com.spoticola.local;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlertDialog;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.content.res.ColorStateList;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.UUID;

/**
 * SpotiCola Local para TVs y tablets Android.
 *
 * 1. Se conecta al servidor en la nube (o al de la red local, buscado por UDP).
 * 2. Abre {servidor}/tv/?device={id}: muestra su código hasta que se vincula desde el panel.
 * 3. Si el panel le asigna el rol "Tótem", la página pasa a /totem y la app se bloquea en modo kiosco
 *    (lock task). Para salir: mantener 5 s la esquina superior izquierda o el botón Atrás y escribir el PIN.
 */
public class MainActivity extends Activity {

    private static final String PREFS = "spoticola";
    private static final long RETRY_MS = 15000;
    private static final long UPDATE_CHECK_MS = 6 * 60 * 60 * 1000L; // cada 6 horas
    private static final long UNLOCK_HOLD_MS = 5000;                  // mantener 5 s para pedir el PIN
    private static final long RELOCK_MS = 10 * 60 * 1000L;            // tras desbloquear con PIN, se vuelve a bloquear a los 10 min
    private static final long TV_EXIT_KIOSK_MS = 10000;               // en /tv sin volver a /totem: el rol cambió
    /** Servidor en la nube: la app se conecta ahí salvo que se marque "Conectarme por red local". */
    static final String CLOUD_SERVER = BuildConfig.DEFAULT_SERVER.isEmpty()
            ? "https://spoticola.haciendaerp.com" : BuildConfig.DEFAULT_SERVER;

    private SharedPreferences prefs;
    private String deviceId;
    private FrameLayout root;
    private WebView webView;
    private View setupView;
    private View unlockCorner;
    private TextView statusText;
    private EditText urlInput;
    private CheckBox localCheck;
    private Button discoverButton;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String currentServer;
    private String lastUrl = "";
    private boolean discovering = false;
    /** Modo kiosco (tótem) activo: Atrás/Menú/Inicio no salen y solo se navega dentro del servidor. */
    private boolean kiosk = false;
    /** Se desbloqueó con PIN: no volver a bloquear hasta recargar o pasados RELOCK_MS. */
    private boolean kioskSuppressed = false;
    private boolean resumed = false;
    private AlertDialog pinDialog;

    private final Runnable updateCheck = new Runnable() {
        @Override public void run() {
            if (currentServer != null) Updater.check(MainActivity.this, currentServer, false, toaster);
            handler.postDelayed(this, UPDATE_CHECK_MS);
        }
    };

    private final Updater.Listener toaster = new Updater.Listener() {
        @Override public void onStatus(String message) {
            Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
        }
    };

    private final Runnable retryLoad = new Runnable() {
        @Override public void run() {
            if (webView != null && currentServer != null) webView.loadUrl(startUrl(currentServer));
        }
    };

    private final Runnable askPin = new Runnable() {
        @Override public void run() { if (kiosk) showPinDialog(); }
    };

    private final Runnable relock = new Runnable() {
        @Override public void run() {
            kioskSuppressed = false;
            onPageUrl(lastUrl);
        }
    };

    private final Runnable leaveKioskOnTv = new Runnable() {
        @Override public void run() {
            // El panel dejó de asignarle el rol Tótem (la página quedó en /tv): salir del kiosco.
            if (kiosk && "/tv".equals(serverSection(lastUrl))) setKiosk(false);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);

        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        // Identificador secreto del dispositivo (el servidor lo usa como token): UUID v4 aleatorio,
        // 122 bits de SecureRandom, guardado para siempre en las preferencias de la app.
        deviceId = prefs.getString("deviceId", null);
        if (deviceId == null) {
            deviceId = UUID.randomUUID().toString();
            prefs.edit().putString("deviceId", deviceId).commit();
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        setContentView(root);

        // Si era un tótem, sigue bloqueado aunque el servidor todavía no responda.
        kiosk = prefs.getBoolean("kiosk", false);

        // Por defecto se conecta al servidor en la nube; el modo local se elige en la configuración.
        String server = prefs.getString("server", "");
        if (server == null || server.isEmpty()) server = CLOUD_SERVER;
        openServer(server);
        updateUnlockCorner();
    }

    private boolean localMode() {
        return prefs.getBoolean("localMode", false);
    }

    // ---------------- WebView ----------------

    private String startUrl(String server) {
        String model = Build.MANUFACTURER + " " + Build.MODEL;
        try { model = URLEncoder.encode(model, "UTF-8"); } catch (Exception ignored) { }
        return server + "/tv/?device=" + deviceId + "&model=" + model;
    }

    /** true si la dirección es del servidor configurado (mismo host y puerto). */
    private boolean isOwnServer(Uri u) {
        if (currentServer == null || u == null || u.getHost() == null) return false;
        Uri s = Uri.parse(currentServer);
        if (s.getHost() == null || !s.getHost().equalsIgnoreCase(u.getHost())) return false;
        return port(s) == port(u);
    }

    private static int port(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equalsIgnoreCase(u.getScheme()) ? 443 : 80;
    }

    /** "/totem", "/tv" u otro texto según la ruta de una página del servidor; null si no es del servidor. */
    private String serverSection(String url) {
        if (url == null) return null;
        Uri u = Uri.parse(url);
        if (!isOwnServer(u)) return null;
        String path = u.getPath() == null ? "" : u.getPath();
        if (path.startsWith("/totem")) return "/totem";
        if (path.equals("/tv") || path.startsWith("/tv/")) return "/tv";
        return path;
    }

    /** Navegación permitida dentro del WebView. En kiosco, solo páginas del servidor configurado. */
    private boolean blockNavigation(String url) {
        if (!kiosk) return false; // fuera del kiosco todo se abre dentro de la app
        Uri u = Uri.parse(url);
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
        boolean allowed = (scheme.equals("http") || scheme.equals("https")) && isOwnServer(u);
        return !allowed;
    }

    /** Cada página o cambio de dirección (también pushState) decide si se entra al modo kiosco. */
    private void onPageUrl(String url) {
        if (url == null) return;
        lastUrl = url;
        String section = serverSection(url);
        if (section == null) return; // página de error local u otra: no cambia el estado
        if ("/totem".equals(section)) {
            handler.removeCallbacks(leaveKioskOnTv);
            if (!kioskSuppressed) setKiosk(true);
        } else if ("/tv".equals(section)) {
            // /tv redirige a /totem cuando el rol es Tótem; si se queda en /tv, el rol cambió.
            handler.removeCallbacks(leaveKioskOnTv);
            if (kiosk) handler.postDelayed(leaveKioskOnTv, TV_EXIT_KIOSK_MS);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void openServer(String server) {
        server = normalize(server);
        currentServer = server;
        prefs.edit().putString("server", server).apply();
        hideSetup();
        // Recargar o cambiar de servidor vuelve a habilitar el bloqueo automático del tótem.
        kioskSuppressed = false;
        handler.removeCallbacks(relock);

        if (webView == null) {
            webView = new WebView(this);
            webView.setBackgroundColor(Color.BLACK);
            // Con foco, el control remoto puede manejar páginas con botones.
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            WebSettings s = webView.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false); // reproducir sin tocar la pantalla
            s.setSupportMultipleWindows(false);           // window.open se abre aquí (y pasa por el filtro)
            s.setTextZoom(100); // ignora el tamaño de fuente del sistema para no deformar el diseño
            s.setCacheMode(WebSettings.LOAD_DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            }
            webView.setWebChromeClient(new WebChromeClient());
            webView.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && !req.isForMainFrame()) return false;
                    return blockNavigation(req.getUrl().toString());
                }

                @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    return blockNavigation(url);
                }

                @Override public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                    onPageUrl(url);
                }

                @Override public void onPageFinished(WebView view, String url) {
                    onPageUrl(url);
                }

                @Override public void onReceivedError(WebView view, int code, String desc, String failingUrl) {
                    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) onLoadFailed();
                }

                @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && req.isForMainFrame()) onLoadFailed();
                }

                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // El motor web se cerró (falta de memoria): recrear la vista y seguir.
                    root.removeView(webView);
                    webView.destroy();
                    webView = null;
                    openServer(currentServer);
                    return true;
                }
            });
            root.addView(webView, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        webView.loadUrl(startUrl(server));
        webView.requestFocus();
        // Buscar una versión nueva de la app poco después de conectar, y luego periódicamente.
        handler.removeCallbacks(updateCheck);
        handler.postDelayed(updateCheck, 20000);
    }

    /** No se pudo cargar la página (servidor apagado o cambió de IP): reintentar y volver a buscarlo. */
    private void onLoadFailed() {
        String hint = kiosk ? "Reintentando automáticamente…" : "Reintentando automáticamente… (botón Atrás = opciones)";
        webView.loadDataWithBaseURL(null,
                "<html><body style='background:#0b1410;color:#cfe8d6;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center'>"
                        + "<div><div style='font-size:8vmin'>📡</div><p style='font-size:3vmin'>Sin conexión con el servidor<br><small>" + currentServer + "</small></p>"
                        + "<p style='font-size:2.2vmin;opacity:.7'>" + hint + "</p></div></body></html>",
                "text/html", "UTF-8", null);
        handler.removeCallbacks(retryLoad);
        handler.postDelayed(retryLoad, RETRY_MS);
        if (localMode()) discover(false); // por si el servidor del local cambió de dirección IP
    }

    // ---------------- Modo kiosco (tótem) ----------------

    private void setKiosk(boolean on) {
        if (kiosk != on) {
            kiosk = on;
            prefs.edit().putBoolean("kiosk", on).apply();
        }
        if (on) {
            hideSetup();
            if (resumed) startLock();
        } else {
            handler.removeCallbacks(leaveKioskOnTv);
            stopLock();
        }
        updateUnlockCorner();
    }

    private boolean inLockTask() {
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
        }
        //noinspection deprecation
        return am.isInLockTaskMode();
    }

    /** Bloqueo total si la app es propietaria del dispositivo; si no, fijar pantalla (screen pinning). */
    private void startLock() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) getSystemService(Context.DEVICE_POLICY_SERVICE);
            if (dpm != null && dpm.isDeviceOwnerApp(getPackageName())) {
                ComponentName admin = new ComponentName(this, AdminReceiver.class);
                dpm.setLockTaskPackages(admin, new String[]{ getPackageName() });
            }
        } catch (Exception ignored) { }
        try {
            if (!inLockTask()) startLockTask();
        } catch (Exception ignored) { }
    }

    private void stopLock() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return;
        try {
            if (inLockTask()) stopLockTask();
        } catch (Exception ignored) { }
    }

    /** Zona invisible en la esquina superior izquierda: mantenerla 5 s pide el PIN. */
    @SuppressLint("ClickableViewAccessibility")
    private void updateUnlockCorner() {
        if (unlockCorner == null) {
            unlockCorner = new View(this);
            unlockCorner.setBackgroundColor(Color.TRANSPARENT);
            unlockCorner.setOnTouchListener(new View.OnTouchListener() {
                @Override public boolean onTouch(View v, MotionEvent e) {
                    int a = e.getActionMasked();
                    if (a == MotionEvent.ACTION_DOWN) {
                        handler.removeCallbacks(askPin);
                        handler.postDelayed(askPin, UNLOCK_HOLD_MS);
                    } else if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL) {
                        handler.removeCallbacks(askPin);
                    }
                    return true;
                }
            });
            root.addView(unlockCorner, new FrameLayout.LayoutParams(dp(72), dp(72), Gravity.TOP | Gravity.START));
        }
        unlockCorner.setVisibility(kiosk ? View.VISIBLE : View.GONE);
        if (kiosk) unlockCorner.bringToFront();
    }

    private void showPinDialog() {
        if (pinDialog != null && pinDialog.isShowing()) return;
        final EditText pin = new EditText(this);
        pin.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        pin.setHint("PIN");
        pin.setSingleLine(true);
        pin.setGravity(Gravity.CENTER);
        final TextView msg = new TextView(this);
        msg.setTextColor(Color.rgb(230, 57, 70));
        msg.setGravity(Gravity.CENTER);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(8), dp(24), 0);
        box.addView(pin);
        box.addView(msg);

        pinDialog = new AlertDialog.Builder(this)
                .setTitle("Salir del modo tótem")
                .setMessage("Escribí el PIN del panel.")
                .setView(box)
                .setPositiveButton("Desbloquear", null) // se maneja abajo para no cerrar con PIN incorrecto
                .setNegativeButton("Cancelar", null)
                .create();
        pinDialog.setOnShowListener(d -> {
            final Button ok = pinDialog.getButton(AlertDialog.BUTTON_POSITIVE);
            ok.setOnClickListener(v -> {
                ok.setEnabled(false);
                msg.setText("Verificando…");
                verifyPin(pin.getText().toString().trim(), new PinResult() {
                    @Override public void done(boolean allowed) {
                        ok.setEnabled(true);
                        if (allowed) {
                            pinDialog.dismiss();
                            unlockKiosk();
                        } else {
                            msg.setText("PIN incorrecto");
                            pin.setText("");
                        }
                    }
                });
            });
            pin.requestFocus();
        });
        pinDialog.show();
    }

    private interface PinResult { void done(boolean allowed); }

    /** POST {servidor}/api/screens/unlock con X-Screen-Token; solo 200 + {"ok":true} desbloquea. */
    private void verifyPin(final String pin, final PinResult cb) {
        final String server = currentServer;
        new Thread(new Runnable() {
            @Override public void run() {
                boolean allowed = false;
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(server + "/api/screens/unlock").openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(10000);
                    c.setUseCaches(false);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setRequestProperty("Content-Type", "application/json");
                    c.setRequestProperty("X-Screen-Token", deviceId);
                    byte[] body = new JSONObject().put("pin", pin).toString().getBytes("UTF-8");
                    try (OutputStream out = c.getOutputStream()) { out.write(body); }
                    if (c.getResponseCode() == 200) {
                        try (InputStream in = c.getInputStream(); ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
                            byte[] b = new byte[4096];
                            int n;
                            while ((n = in.read(b)) > 0 && buf.size() < 65536) buf.write(b, 0, n);
                            allowed = new JSONObject(buf.toString("UTF-8")).optBoolean("ok", false);
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (c != null) c.disconnect();
                }
                final boolean result = allowed;
                runOnUiThread(new Runnable() { @Override public void run() { cb.done(result); } });
            }
        }, "unlock").start();
    }

    private void unlockKiosk() {
        kioskSuppressed = true;
        setKiosk(false);
        handler.removeCallbacks(relock);
        handler.postDelayed(relock, RELOCK_MS);
        showMenu();
    }

    // ---------------- Búsqueda automática ----------------

    private void discover(final boolean fromSetup) {
        if (discovering) return;
        discovering = true;
        Discovery.find(new Discovery.Callback() {
            @Override public void onResult(final String url) {
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        discovering = false;
                        if (fromSetup && (localCheck == null || !localCheck.isChecked())) return; // se desmarcó mientras buscaba
                        if (url != null) {
                            prefs.edit().putBoolean("localMode", true).apply();
                            if (!url.equals(currentServer)) openServer(url);
                            else if (fromSetup) hideSetup();
                        } else if (fromSetup) {
                            setStatus("No se encontró el servidor en la red.\nEscribí la dirección que muestra la computadora (ej. http://192.168.0.10:3217) y presioná Conectar.");
                            if (urlInput != null) urlInput.requestFocus();
                        }
                    }
                });
            }
        });
    }

    // ---------------- Pantalla de configuración ----------------

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    private Button button(String text, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(420), ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(10);
        b.setLayoutParams(lp);
        return b;
    }

    private void showSetup(String status) {
        if (kiosk) return; // en modo tótem no se cambia el servidor sin PIN
        if (setupView == null) {
            LinearLayout box = new LinearLayout(this);
            box.setOrientation(LinearLayout.VERTICAL);
            box.setGravity(Gravity.CENTER);
            box.setBackgroundColor(Color.rgb(11, 20, 16));
            box.setPadding(dp(32), dp(32), dp(32), dp(32));

            TextView title = new TextView(this);
            title.setText("SpotiCola Local");
            title.setTextColor(Color.WHITE);
            title.setTextSize(34);
            title.setGravity(Gravity.CENTER);
            box.addView(title);

            statusText = new TextView(this);
            statusText.setTextColor(Color.rgb(207, 232, 214));
            statusText.setTextSize(18);
            statusText.setGravity(Gravity.CENTER);
            statusText.setPadding(0, dp(16), 0, dp(16));
            box.addView(statusText);

            urlInput = new EditText(this);
            urlInput.setHint("http://192.168.0.10:3217");
            urlInput.setTextColor(Color.WHITE);
            urlInput.setHintTextColor(Color.GRAY);
            urlInput.setSingleLine(true);
            urlInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
            urlInput.setImeOptions(EditorInfo.IME_ACTION_GO);
            urlInput.setLayoutParams(new LinearLayout.LayoutParams(dp(420), ViewGroup.LayoutParams.WRAP_CONTENT));
            urlInput.setOnEditorActionListener(new TextView.OnEditorActionListener() {
                @Override public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                    connectManual();
                    return true;
                }
            });

            // Casilla: sin marcar = servidor en la nube; marcada = servidor en la red del local.
            localCheck = new CheckBox(this);
            localCheck.setText("Conectarme por red local (servidor en este local)");
            localCheck.setTextColor(Color.WHITE);
            localCheck.setTextSize(18);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                localCheck.setButtonTintList(ColorStateList.valueOf(Color.rgb(29, 185, 84)));
            }
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(dp(420), ViewGroup.LayoutParams.WRAP_CONTENT);
            clp.bottomMargin = dp(6);
            localCheck.setLayoutParams(clp);
            localCheck.setChecked(localMode());
            localCheck.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() {
                @Override public void onCheckedChanged(CompoundButton b, boolean local) {
                    applyMode(local, true);
                }
            });
            box.addView(localCheck);
            box.addView(urlInput);

            box.addView(button("Conectar", new View.OnClickListener() {
                @Override public void onClick(View v) { connectManual(); }
            }));
            discoverButton = button("Buscar servidor en la red local", new View.OnClickListener() {
                @Override public void onClick(View v) { setStatus("Buscando el servidor en la red…"); discover(true); }
            });
            box.addView(discoverButton);
            box.addView(button("Buscar actualización de la app", new View.OnClickListener() {
                @Override public void onClick(View v) { checkUpdate(); }
            }));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                box.addView(button("Permitir inicio automático al encender", new View.OnClickListener() {
                    @Override public void onClick(View v) { requestAutostart(); }
                }));
            }

            // El ID del dispositivo es secreto (lo usa el servidor como token): no se muestra.
            TextView ver = new TextView(this);
            ver.setText("SpotiCola Local v" + BuildConfig.VERSION_NAME);
            ver.setTextColor(Color.rgb(120, 140, 128));
            ver.setTextSize(13);
            ver.setPadding(0, dp(20), 0, 0);
            box.addView(ver);

            setupView = box;
            root.addView(setupView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        localCheck.setChecked(localMode());
        applyMode(localMode(), false);
        setupView.setVisibility(View.VISIBLE);
        setupView.bringToFront();
        setStatus(status);
    }

    /** Muestra la dirección y los botones de cada modo. userAction = se tocó la casilla. */
    private void applyMode(boolean local, boolean userAction) {
        String saved = prefs.getString("server", "");
        String lastLocal = prefs.getString("lastLocalServer", "");
        if (local) {
            urlInput.setText(!lastLocal.isEmpty() ? lastLocal : (saved.isEmpty() || saved.equals(CLOUD_SERVER) ? "http://" : saved));
            urlInput.setHint("http://192.168.0.10:3217");
            discoverButton.setVisibility(View.VISIBLE);
            if (userAction) {
                setStatus("Buscando el servidor en la red local…");
                discover(true);
            }
        } else {
            urlInput.setText(saved.isEmpty() || localMode() ? CLOUD_SERVER : saved);
            urlInput.setHint(CLOUD_SERVER);
            discoverButton.setVisibility(View.GONE);
            if (userAction) setStatus("Se usará el servidor en la nube. Presioná Conectar.");
        }
        urlInput.setSelection(urlInput.getText().length());
    }

    private void checkUpdate() {
        String server = currentServer != null ? currentServer : CLOUD_SERVER;
        Updater.check(this, server, true, toaster);
    }

    private void hideSetup() {
        if (setupView != null) setupView.setVisibility(View.GONE);
    }

    private void setStatus(String s) {
        if (statusText != null) statusText.setText(s);
    }

    private void connectManual() {
        String url = normalize(urlInput.getText().toString());
        if (url.length() < 10) {
            setStatus("Escribí la dirección completa, por ejemplo http://192.168.0.10:3217");
            return;
        }
        boolean local = localCheck != null && localCheck.isChecked();
        SharedPreferences.Editor e = prefs.edit().putBoolean("localMode", local);
        if (local) e.putString("lastLocalServer", url);
        e.apply();
        openServer(url);
    }

    private static String normalize(String url) {
        url = url.trim();
        if (!url.startsWith("http://") && !url.startsWith("https://")) url = "http://" + url;
        while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
        return url;
    }

    private void requestAutostart() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        if (Settings.canDrawOverlays(this)) {
            setStatus("El inicio automático ya está permitido ✓");
            return;
        }
        try {
            startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
        } catch (Exception e) {
            setStatus("Este equipo no tiene ese ajuste. Para abrir la app al encender, elegila como pantalla de inicio o usá la opción de inicio automático del equipo.");
        }
    }

    // ---------------- Control remoto y botones ----------------

    @Override
    public void onBackPressed() {
        if (kiosk) return; // en modo tótem Atrás no sale (mantenerlo 5 s pide el PIN)
        if (setupView != null && setupView.getVisibility() == View.VISIBLE) {
            if (currentServer != null) hideSetup();
            return;
        }
        showMenu();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (kiosk) {
            if (keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.getRepeatCount() == 0) {
                    handler.removeCallbacks(askPin);
                    handler.postDelayed(askPin, UNLOCK_HOLD_MS);
                }
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS
                    || keyCode == KeyEvent.KEYCODE_APP_SWITCH || keyCode == KeyEvent.KEYCODE_SEARCH) return true;
            return super.onKeyDown(keyCode, event);
        }
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            showMenu();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (kiosk) {
            if (keyCode == KeyEvent.KEYCODE_BACK) {
                handler.removeCallbacks(askPin);
                return true;
            }
            if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS
                    || keyCode == KeyEvent.KEYCODE_APP_SWITCH || keyCode == KeyEvent.KEYCODE_SEARCH) return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    private void showMenu() {
        if (kiosk) return;
        String[] items = { "Recargar pantalla", "Cambiar servidor (nube / red local)", "Actualizar la app (v" + BuildConfig.VERSION_NAME + ")", "Salir de la app" };
        new AlertDialog.Builder(this)
                .setTitle("SpotiCola Local")
                .setItems(items, (dialog, which) -> {
                    if (which == 0) { if (currentServer != null) openServer(currentServer); }
                    else if (which == 1) showSetup("Servidor actual: " + (currentServer == null ? "—" : currentServer));
                    else if (which == 2) checkUpdate();
                    else finishAffinity();
                })
                .show();
    }

    // ---------------- Ciclo de vida ----------------

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (webView != null) webView.onResume();
        // Tótem: (re)entrar al bloqueo; con fijación de pantalla el usuario pudo haberla quitado.
        if (kiosk) startLock();
        // Volvió de dar el permiso "instalar apps de este origen": seguir con la actualización.
        if (Updater.waitingPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && getPackageManager().canRequestPackageInstalls()) {
            Updater.waitingPermission = false;
            checkUpdate();
        }
    }

    @Override
    protected void onPause() {
        // No pausamos el WebView: la música y la cola deben seguir actualizándose.
        resumed = false;
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}
