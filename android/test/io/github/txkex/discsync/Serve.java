package io.github.txkex.discsync;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import org.json.JSONTokener;

/** Shows the phone app in a browser, with the real engine syncing between two folders. For working on the pages. */
public final class Serve {
    private static final String BRIDGE = "<script>window.ART='/art/';const ask=(c,...a)=>{const x=new XMLHttpRequest();x.open('POST','/call/'+c,false);x.send(a.map(encodeURIComponent).join('&'));return x.responseText};window.phone=new Proxy({},{get:(_,c)=>(...a)=>ask(c,...a)});setInterval(()=>{const s=phone.state();if(s!==window.was){window.was=s;onState(JSON.parse(s))}},150)</script>";
    public static void main(String[] a) throws Exception { // pages, folder with music/, disc/ and data/, port
        Path pages = Paths.get(a[0]), top = Paths.get(a[1]); Core core = new Core(top.resolve("data").toFile(), () -> {}); Disk.Drive drive = new Disk.Drive(top.resolve("disc"), true);
        if (!core.text("folder", "").isEmpty()) core.phone(new Disk.Music(top.resolve("music")), false); if (!core.text("disc", "").isEmpty()) core.card(drive, "TEST");
        HttpServer s = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), Integer.parseInt(a[2])), 0); s.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(8));
        s.createContext("/call/", x -> {
            String[] v = new String(x.getRequestBody().readAllBytes(), StandardCharsets.UTF_8).split("&"); for (int i = 0; i < v.length; i++) v[i] = URLDecoder.decode(v[i], StandardCharsets.UTF_8); String out = "";
            switch (x.getRequestURI().getPath().substring(6)) {
                case "state": out = core.state().toString(); break; case "albums": out = core.albums().toString(); break;
                case "option": core.option(v[0], new JSONTokener(v[1]).nextValue()); break; case "album": core.album(v[0], Boolean.parseBoolean(v[1])); break;
                case "sync": core.start(); break; case "stop": core.stop(); break; case "rescan": core.scan(); core.check(); break;
                case "pickMusic": core.set("folder", "Music"); core.phone(new Disk.Music(top.resolve("music")), true); break; case "pickDisc": core.set("disc", "Snowsky Disc"); core.card(drive, "TEST"); break;
                case "plug": drive.gone = !Boolean.parseBoolean(v[0]); core.check(); break; case "slow": drive.slow = Integer.parseInt(v[0]); break; default: // tint and eject do nothing here
            }
            send(x, "application/json", out.getBytes(StandardCharsets.UTF_8));
        });
        s.createContext("/art/", x -> { Core.Song g = core.byId(x.getRequestURI().getPath().substring(5)); Path p = g == null ? null : Paths.get(g.uri).resolveSibling("cover.jpg"); send(x, "image/jpeg", p != null && Files.exists(p) ? Files.readAllBytes(p) : null); });
        s.createContext("/", x -> {
            String n = x.getRequestURI().getPath().substring(1); if (n.isEmpty()) n = "index.html"; Path p = pages.resolve(n).normalize(); byte[] b = p.startsWith(pages) && Files.isRegularFile(p) ? Files.readAllBytes(p) : null;
            if (n.equals("index.html")) b = new String(b, StandardCharsets.UTF_8).replace("<script src=\"firmware.js\">", BRIDGE + "<script src=\"firmware.js\">").getBytes(StandardCharsets.UTF_8);
            send(x, n.endsWith(".html") ? "text/html" : n.endsWith(".js") ? "text/javascript" : n.endsWith(".css") ? "text/css" : n.endsWith(".png") ? "image/png" : "font/woff2", b);
        });
        s.start(); System.out.println("http://localhost:" + a[2]);
    }
    private static void send(HttpExchange x, String type, byte[] b) throws IOException { x.getResponseHeaders().set("Content-Type", type); x.sendResponseHeaders(b == null ? 404 : 200, b == null || b.length == 0 ? -1 : b.length); if (b != null && b.length > 0) x.getResponseBody().write(b); x.close(); }
}
