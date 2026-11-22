package com.spoticola.local;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Busca el servidor de SpotiCola en la red local enviando un mensaje UDP de difusión. */
final class Discovery {

    static final int PORT = 41235;
    private static final byte[] MESSAGE = "SPOTICOLA_DISCOVER".getBytes(Charset.forName("UTF-8"));

    interface Callback { void onResult(String url); }

    private Discovery() { }

    static void find(final Callback cb) {
        new Thread(new Runnable() {
            @Override public void run() {
                String found = null;
                for (int attempt = 0; attempt < 4 && found == null; attempt++) {
                    found = tryOnce();
                }
                cb.onResult(found);
            }
        }, "discovery").start();
    }

    private static String tryOnce() {
        DatagramSocket socket = null;
        try {
            socket = new DatagramSocket();
            socket.setBroadcast(true);
            socket.setSoTimeout(1500);
            for (InetAddress addr : broadcastAddresses()) {
                try {
                    socket.send(new DatagramPacket(MESSAGE, MESSAGE.length, addr, PORT));
                } catch (Exception ignored) { }
            }
            byte[] buf = new byte[1024];
            long until = System.currentTimeMillis() + 1500;
            while (System.currentTimeMillis() < until) {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                try {
                    socket.receive(p);
                } catch (SocketTimeoutException e) {
                    break;
                }
                try {
                    JSONObject json = new JSONObject(new String(p.getData(), 0, p.getLength(), "UTF-8"));
                    if ("spoticola".equals(json.optString("app"))) {
                        String url = json.optString("url", "");
                        if (!url.isEmpty()) return url;
                    }
                } catch (Exception ignored) { }
            }
        } catch (Exception ignored) {
        } finally {
            if (socket != null) socket.close();
        }
        return null;
    }

    /** Dirección de difusión de cada red (Wi-Fi o cable) más la global 255.255.255.255. */
    private static List<InetAddress> broadcastAddresses() {
        List<InetAddress> list = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    if (ia.getBroadcast() != null && !list.contains(ia.getBroadcast())) list.add(ia.getBroadcast());
                }
            }
        } catch (Exception ignored) { }
        try {
            list.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) { }
        return list;
    }
}
