package com.spoticola.local;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abre SpotiCola Local automáticamente al encender el equipo o al actualizar la app. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        Intent start = new Intent(context, MainActivity.class);
        start.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        try {
            context.startActivity(start);
        } catch (Exception ignored) {
            // Android 10+ sin permiso de superposición: el usuario debe habilitarlo desde la app.
        }
    }
}
