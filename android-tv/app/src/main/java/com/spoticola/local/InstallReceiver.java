package com.spoticola.local;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** Resultado de la instalación de una actualización. */
public class InstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            // Android pide confirmar la actualización (solo la primera vez en Android 12+).
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { context.startActivity(confirm); } catch (Exception ignored) { }
            }
            return;
        }
        if (status != PackageInstaller.STATUS_SUCCESS) {
            // Que la búsqueda automática no reintente sin fin un APK que no se puede instalar
            // (por ejemplo, firmado con otra clave). "Buscar actualización" sí lo reintenta.
            String sha = Updater.prefs(context).getString("installingSha", "");
            Updater.prefs(context).edit().putString("failedSha", sha).apply();
            if (status != PackageInstaller.STATUS_FAILURE_ABORTED) {
                String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
                Toast.makeText(context, "No se pudo instalar la actualización" + (msg != null ? ": " + msg : ""), Toast.LENGTH_LONG).show();
            }
        }
        // Al terminar bien, MY_PACKAGE_REPLACED (BootReceiver) vuelve a abrir la app actualizada.
    }
}
