package com.spoticola.local;

import android.app.admin.DeviceAdminReceiver;

/**
 * Administrador del dispositivo. Solo hace falta para el modo tótem con bloqueo total:
 *   adb shell dpm set-device-owner com.spoticola.local/.AdminReceiver
 * Siendo propietaria del dispositivo, la app se autoriza a sí misma para el modo kiosco (lock task)
 * y Inicio/Recientes/barra de estado quedan bloqueados. Sin esto se usa la fijación de pantalla.
 */
public class AdminReceiver extends DeviceAdminReceiver { }
