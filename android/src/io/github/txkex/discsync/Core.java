package io.github.txkex.discsync;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Library, plan and sync. Has no Android code in it, so it can be tested on a computer. All work runs on one thread. */
final class Core {
    static final String PART = ".discsync-part";
    static final long RESERVE = 600L << 20; // Disco only caches covers with 500 MB free
    private static final int CLUSTER = 131072;

    static final class Song {
        String id, uri, rel, title, artist, albumArtist, album, albumKey; long size, mtime, added; int track, disc, year;
        List<Phone.Item> side = new ArrayList<>();
    }
    static final class Entry {
        final String rel, uri, album; final long size, mtime, added; final boolean song;
        Entry(String rel, String uri, String album, long size, long mtime, long added, boolean song) { this.rel = rel; this.uri = uri; this.album = album; this.size = size; this.mtime = mtime; this.added = added; this.song = song; }
    }
    static final class Plan { List<Entry> copy = new ArrayList<>(), adopt = new ArrayList<>(); List<String> remove = new ArrayList<>(), gone = new ArrayList<>(), parts = new ArrayList<>(); long bytes; int songs, unplayable, kept; }
    private static final class SourceError extends IOException { SourceError(Throwable t) { super(t); } }
    private static final class Stopped extends IOException {}

    private final File dir; private final Runnable changed;
    final ExecutorService work = Executors.newSingleThreadExecutor();
    private final JSONObject settings;
    private volatile Phone phone; private volatile Card card;
    private volatile Map<String, Song> songs = new LinkedHashMap<>();
    private volatile boolean connected, stop, ready;
    private volatile int[] scan; private volatile Plan plan; private volatile long[] space;
    private volatile JSONObject manifest, job, note;
    private volatile Set<String> onDisc = Collections.emptySet();
    private volatile int notes, rev;

    Core(File dir, Runnable changed) {
        this.dir = dir; this.changed = changed;
        settings = read("settings.json");
        manifest = new JSONObject();
        JSONArray saved = read("library.json").optJSONArray("songs");
        Map<String, Song> m = new LinkedHashMap<>();
        for (int i = 0; saved != null && i < saved.length(); i++) { Song s = song(saved.optJSONObject(i)); if (s != null) m.put(s.uri, s); }
        songs = m; group(m.values());
    }

    // ---- Settings

    synchronized String text(String k, String or) { return settings.optString(k, or); }
    synchronized boolean flag(String k, boolean or) { return settings.optBoolean(k, or); }
    synchronized void set(String k, Object v) { try { settings.put(k, v); } catch (JSONException e) { throw new IllegalArgumentException(e); } write("settings.json", settings); }
    private synchronized Set<String> names(String k) { Set<String> out = new HashSet<>(); JSONArray a = settings.optJSONArray(k); for (int i = 0; a != null && i < a.length(); i++) out.add(a.optString(i)); return out; }

    /** A choice made on screen. Unknown names and values are ignored. */
    void option(String k, Object v) {
        boolean ok;
        switch (k) {
            case "body": ok = "black blue pink white".contains(String.valueOf(v)); break;
            case "firmware": ok = "stock disco5 disco4 discfw diskos unsure".contains(String.valueOf(v)); break;
            case "auto": case "lyrics": case "covers": case "remove": case "all": case "setup": ok = v instanceof Boolean; break;
            default: ok = false;
        }
        if (!ok) return;
        set(k, v); rev++; if (!k.equals("body") && !k.equals("setup") && !k.equals("auto")) replan(); changed.run();
    }
    void album(String key, boolean on) {
        boolean all = flag("all", true); Set<String> s = names(all ? "skip" : "picked");
        if (all != on) s.add(key); else s.remove(key);
        set(all ? "skip" : "picked", new JSONArray(s)); rev++; replan(); changed.run();
    }
    private boolean wanted(Song s, boolean all, Set<String> skip, Set<String> picked) { return all ? !skip.contains(s.albumKey) : picked.contains(s.albumKey); }

    // ---- Places

    void phone(Phone p, boolean isNew) { phone = p; if (isNew) { ready = false; songs = new LinkedHashMap<>(); plan = null; } scan(); }
    /** id names the card, so every card keeps its own list of what was put on it. */
    void card(Card c, String id) {
        stop = true;
        work.execute(() -> { stop = false; card = c; connected = false; plan = null; manifest = read(manifestName(id)); manifestId = id; seen(); });
        check();
    }
    private String manifestId = "";
    private static String manifestName(String id) { return "disc-" + id.replaceAll("[^A-Za-z0-9-]", "_") + ".json"; }

    /** Looks whether the Disc is there, and syncs if it was just plugged in. */
    void check() {
        work.execute(() -> {
            Card c = card; boolean was = connected; connected = c != null && c.alive();
            if (connected) space = c.space();
            if (connected != was) { if (connected) replan(); else plan = null; }
            changed.run();
            if (connected && !was) autoSync();
        });
    }
    private void autoSync() { work.execute(() -> { if (flag("auto", true) && flag("started", false) && ready && connected && plan != null && todo(plan) > 0) sync(); }); }

    // ---- Library

    void scan() {
        work.execute(() -> {
            Phone p = phone; if (p == null) return;
            scan = new int[] { 0, 0 }; changed.run();
            try {
                List<Phone.Item> audio = new ArrayList<>(); Map<String, List<Phone.Item>> lyrics = new HashMap<>(), covers = new HashMap<>();
                for (Phone.Item f : p.list()) {
                    String n = Rules.name(f.rel);
                    if (f.size <= 0) continue;
                    if (Rules.AUDIO.contains(Rules.ext(n))) audio.add(f);
                    else if (Rules.cover(n)) covers.computeIfAbsent(Rules.dir(f.rel), k -> new ArrayList<>()).add(f);
                    else if (Rules.lyrics(n)) lyrics.computeIfAbsent(Rules.key(Rules.stem(f.rel)), k -> new ArrayList<>()).add(f);
                }
                Map<String, Song> old = songs, now = new LinkedHashMap<>(); long last = System.currentTimeMillis(); int done = 0;
                for (Phone.Item f : audio) {
                    Song s = old.get(f.uri);
                    if (s == null || s.size != f.size || s.mtime != f.mtime || !s.rel.equals(f.rel)) s = make(f, p.tags(f), s);
                    List<Phone.Item> side = new ArrayList<>(lyrics.getOrDefault(Rules.key(Rules.stem(f.rel)), Collections.emptyList()));
                    side.addAll(covers.getOrDefault(Rules.dir(f.rel), Collections.emptyList())); s.side = side;
                    now.put(f.uri, s); done++;
                    if (System.currentTimeMillis() - last > 300) { last = System.currentTimeMillis(); scan = new int[] { done, audio.size() }; changed.run(); }
                }
                group(now.values()); songs = now; ready = true; saveLibrary(); seen(); plan();
            } catch (IOException | RuntimeException e) {
                say("Couldn't read your music folder. Open Settings and choose it again.", "warn");
            } finally { scan = null; changed.run(); }
            autoSync();
        });
    }

    private static Song make(Phone.Item f, Phone.Tags t, Song old) {
        Song s = new Song(); String[] p = f.rel.split("/"); int n = p.length, up = n > 2 && p[n - 2].matches("(?i)(cd|dis[ck])\\s*\\d+") ? 1 : 0;
        s.uri = f.uri; s.rel = f.rel; s.size = f.size; s.mtime = f.mtime; s.id = Integer.toHexString(f.uri.hashCode()) + Long.toHexString(f.size); s.added = old != null ? old.added : f.mtime;
        s.title = or(t.title, Rules.stem(p[n - 1]).replaceFirst("^\\d{1,3}[ ._-]+(?=\\S)", ""));
        s.album = or(t.album, n > 1 ? p[n - 2 - up] : "Unknown album"); s.artist = or(t.artist, or(t.albumArtist, n > 2 + up ? p[n - 3 - up] : "Unknown artist")); s.albumArtist = or(t.albumArtist, s.artist);
        s.track = t.track; s.disc = t.disc; s.year = t.year; return s;
    }
    private static String or(String a, String b) { return a == null || a.trim().isEmpty() ? b : a.trim(); }

    /** Songs in the same folder with the same album name belong together, whatever their artists say. */
    private static void group(Iterable<Song> all) {
        Map<String, Map<String, Integer>> count = new HashMap<>();
        for (Song s : all) {
            s.albumKey = Rules.key(Rules.dir(s.rel).replaceFirst("(?i)/(cd|dis[ck])\\s*\\d+$", "") + "|" + s.album);
            count.computeIfAbsent(s.albumKey, k -> new HashMap<>()).merge(s.albumArtist, 1, Integer::sum);
        }
        for (Song s : all) {
            int total = 0, top = 0; String name = s.albumArtist;
            for (Map.Entry<String, Integer> e : count.get(s.albumKey).entrySet()) { total += e.getValue(); if (e.getValue() > top) { top = e.getValue(); name = e.getKey(); } }
            s.albumArtist = top >= total * 0.6 ? name : "Various Artists";
        }
    }

    // ---- Plan

    private void replan() { work.execute(() -> { try { plan(); } catch (IOException e) { lost(); } changed.run(); }); }
    private static int todo(Plan p) { return p.copy.size() + p.remove.size(); }

    private void plan() throws IOException {
        Card c = card; if (!ready || c == null || !connected) { plan = null; return; }
        JSONObject files = files(); String base = base(c), fw = text("firmware", "unsure");
        boolean all = flag("all", true), lyr = flag("lyrics", true), cov = flag("covers", true); Set<String> skip = names("skip"), picked = names("picked");
        Plan p = new Plan(); Map<String, Entry> want = new LinkedHashMap<>();
        for (Song s : songs.values()) {
            if (!wanted(s, all, skip, picked)) continue;
            if (!Rules.plays(fw, Rules.ext(s.rel))) { p.unplayable++; continue; }
            String rel = Rules.join(base, Rules.cardPath(s.rel));
            if (want.putIfAbsent(Rules.key(rel), new Entry(rel, s.uri, s.albumKey, s.size, s.mtime, s.added, true)) != null) continue;
            for (Phone.Item f : s.side) {
                if (!(Rules.lyrics(f.rel) ? lyr : cov)) continue;
                String r = Rules.join(base, Rules.cardPath(f.rel));
                want.putIfAbsent(Rules.key(r), new Entry(r, f.uri, s.albumKey, f.size, f.mtime, s.added, false));
            }
        }
        Map<String, String> dirs = new HashMap<>();
        for (Entry e : want.values()) dirs.put(Rules.key(Rules.dir(e.rel)), Rules.dir(e.rel));
        for (Iterator<String> i = files.keys(); i.hasNext();) { String d = Rules.dir(files.optJSONObject(i.next()).optString("rel")); dirs.put(Rules.key(d), d); }
        Map<String, Long> have = new HashMap<>();
        for (String d : dirs.values()) {
            Map<String, Long> in = c.list(d); if (in == null) continue;
            for (Map.Entry<String, Long> f : in.entrySet()) { String r = Rules.join(d, f.getKey()); if (r.endsWith(PART)) p.parts.add(r); else have.put(Rules.key(r), f.getValue()); }
        }
        if (!c.alive()) throw new IOException("gone");
        for (Map.Entry<String, Entry> x : want.entrySet()) {
            Entry e = x.getValue(); JSONObject m = files.optJSONObject(x.getKey()); Long there = have.get(x.getKey());
            if (there == null) p.copy.add(e);
            else if (m != null && m.optBoolean("own")) { if (m.optLong("size") != e.size || m.optLong("mtime") != e.mtime || there == 0) p.copy.add(e); } // a computer may have fixed its tags since: leave that
            else if (there == e.size || !e.song) p.adopt.add(e);
            else { p.kept++; p.adopt.add(e); } // put there by a computer or by hand: never replaced
        }
        for (Iterator<String> i = files.keys(); i.hasNext();) {
            String k = i.next(); if (want.containsKey(k)) continue;
            if (!have.containsKey(k)) p.gone.add(k); else if (flag("remove", false) && files.optJSONObject(k).optBoolean("own")) p.remove.add(k);
        }
        p.copy.sort((a, b) -> Long.compare(b.added, a.added));
        for (Entry e : p.copy) { p.bytes += e.size; if (e.song) p.songs++; }
        plan = p; adopt(p); space = c.space();
    }

    /** What is already on the card counts as synced, but only files this phone copied ("own") are ever replaced or removed. */
    private void adopt(Plan p) {
        if (p.adopt.isEmpty() && p.gone.isEmpty()) { seen(); return; }
        JSONObject files = files(); boolean dirty = !p.gone.isEmpty();
        for (Entry e : p.adopt) if (!files.has(Rules.key(e.rel))) { record(files, e, false); dirty = true; }
        for (String k : p.gone) files.remove(k);
        if (dirty) saveManifest(); seen();
    }
    private JSONObject files() { JSONObject f = manifest.optJSONObject("files"); if (f == null) try { manifest.put("files", f = new JSONObject()); } catch (JSONException e) { throw new IllegalStateException(e); } return f; }
    private static void record(JSONObject files, Entry e, boolean own) { try { files.put(Rules.key(e.rel), new JSONObject().put("rel", e.rel).put("size", e.size).put("mtime", e.mtime).put("own", own)); } catch (JSONException x) { throw new IllegalStateException(x); } }

    /** Where songs go. If the card already has this music directly on it, new songs go beside it. */
    private String base(Card c) throws IOException {
        if (!c.whole()) return "";
        if (manifest.has("base")) return manifest.optString("base");
        int music = 0, root = 0, n = 0;
        for (Song s : songs.values()) {
            if (n++ >= 60) break;
            String rel = Rules.cardPath(s.rel), name = Rules.key(Rules.name(rel));
            if (hasName(c.list(Rules.join("Music", Rules.dir(rel))), name)) music++; else if (hasName(c.list(Rules.dir(rel)), name)) root++;
        }
        String b = root > music ? "" : "Music"; try { manifest.put("base", b); } catch (JSONException e) { throw new IllegalStateException(e); } return b;
    }
    private static boolean hasName(Map<String, Long> in, String name) { if (in != null) for (String n : in.keySet()) if (Rules.key(n).equals(name)) return true; return false; }

    private void seen() { // library files that are on the card, by path without the base folder
        Set<String> out = new HashSet<>(); JSONObject files = files(); String base = manifest.optString("base", ""); int cut = base.isEmpty() ? 0 : base.length() + 1;
        for (Iterator<String> i = files.keys(); i.hasNext();) { String k = i.next(); if (k.length() > cut) out.add(k.substring(cut)); }
        onDisc = out; rev++;
    }

    // ---- Sync

    void stop() { stop = true; }
    void start() { set("started", true); work.execute(this::sync); }
    boolean busy() { return job != null; }

    private void sync() {
        Card c = card; Phone ph = phone; stop = false;
        if (c == null || ph == null) return;
        int copied = 0, lyrics = 0, removed = 0, noRoom = 0, failed = 0; boolean stopped = false;
        try {
            connected = c.alive(); if (!connected) { lost(); return; }
            plan(); Plan p = plan; if (p == null) return;
            progress(0, p, 0, ""); changed.run();
            JSONObject files = files(); long bytes = 0, saved = System.currentTimeMillis(); int step = 0;
            for (String r : p.parts) c.delete(r);
            for (String k : p.remove) {
                if (stop) throw new Stopped();
                String rel = files.optJSONObject(k).optString("rel"); progress(++step, p, 0, Rules.name(rel));
                c.delete(rel); files.remove(k); removed++;
                for (String d = Rules.dir(rel); !d.isEmpty() && !d.equalsIgnoreCase(manifest.optString("base")); d = Rules.dir(d)) { Map<String, Long> in = c.list(d); if (in != null && !in.isEmpty()) break; c.prune(d); }
            }
            long[] sp = c.space(); long free = sp == null ? Long.MAX_VALUE : sp[0] - RESERVE;
            for (Entry e : p.copy) {
                if (stop) throw new Stopped();
                long need = (e.size + CLUSTER - 1) / CLUSTER * CLUSTER; progress(++step, p, bytes, Rules.name(e.rel));
                if (need > free) { if (e.song) noRoom++; bytes += e.size; continue; }
                try {
                    copy(ph, c, e, p, step, bytes); record(files, e, true); free -= need;
                    if (e.song) copied++; else if (Rules.lyrics(e.rel)) lyrics++;
                } catch (Stopped x) { throw x; }
                catch (IOException x) {
                    if (!c.alive()) throw x;
                    if (String.valueOf(x.getMessage()).contains("ENOSPC")) { free = 0; if (e.song) noRoom++; } else failed++;
                }
                bytes += e.size;
                if (System.currentTimeMillis() - saved > 5000) { saved = System.currentTimeMillis(); saveManifest(); seen(); }
            }
        } catch (Stopped e) { stopped = true; }
        catch (IOException | RuntimeException e) { if (!c.alive()) { lost(); return; } failed++; }
        finally { saveManifest(); seen(); job = null; try { plan(); } catch (IOException e) { plan = null; } changed.run(); }
        List<String> parts = new ArrayList<>();
        if (copied > 0) parts.add(count(copied, "song") + " added"); if (lyrics > 0) parts.add(lyrics + " lyrics added"); if (removed > 0) parts.add(count(removed, "file") + " removed");
        String bad = (noRoom > 0 ? " " + count(noRoom, "song") + " didn't fit." : "") + (failed > 0 ? " " + count(failed, "file") + " couldn't be copied." : "");
        say((stopped ? "Stopped. " : "") + (parts.isEmpty() ? (stopped || !bad.isEmpty() ? "" : "Your Disc is up to date.") : String.join(", ", parts) + ".") + bad, bad.isEmpty() ? "ok" : "warn"); changed.run();
    }

    private void copy(Phone ph, Card c, Entry e, Plan p, int step, long before) throws IOException {
        String tmp = e.rel + PART; long n = 0, last = 0; byte[] buf = new byte[1 << 18]; boolean done = false;
        try {
            InputStream in; try { in = ph.open(e.uri); } catch (IOException | RuntimeException x) { throw new SourceError(x); }
            try (InputStream src = in; OutputStream out = c.create(tmp)) {
                for (;;) {
                    if (stop) throw new Stopped();
                    int r; try { r = src.read(buf); } catch (IOException x) { throw new SourceError(x); }
                    if (r < 0) break;
                    out.write(buf, 0, r); n += r;
                    if (System.currentTimeMillis() - last > 200) { last = System.currentTimeMillis(); progress(step, p, before + n, Rules.name(e.rel)); }
                }
            }
            if (n != e.size) throw new SourceError(new IOException("The file changed while copying"));
            Map<String, Long> in2 = c.list(Rules.dir(e.rel)); Long wrote = in2 == null ? null : in2.get(Rules.name(tmp));
            if (wrote == null || wrote != n) throw new IOException("The copy is incomplete");
            if (hasName(in2, Rules.key(Rules.name(e.rel)))) c.delete(e.rel);
            c.rename(tmp, Rules.name(e.rel)); done = true;
        } finally { if (!done) try { c.delete(tmp); } catch (IOException | RuntimeException x) { /* cleaned up next time */ } }
    }

    private void progress(int step, Plan p, long bytes, String name) {
        try { job = new JSONObject().put("step", step).put("total", todo(p)).put("bytes", bytes).put("totalBytes", p.bytes).put("name", name); } catch (JSONException e) { throw new IllegalStateException(e); }
        changed.run();
    }
    private void lost() { boolean was = job != null; connected = false; plan = null; job = null; if (was || stop) stop = false; say("The Disc was disconnected. Plug it back in to carry on.", "warn"); changed.run(); }
    private void say(String text, String kind) { try { note = new JSONObject().put("n", ++notes).put("text", text.trim()).put("kind", kind); } catch (JSONException e) { throw new IllegalStateException(e); } }
    void tell(String text) { say(text, "warn"); changed.run(); }
    private static String count(int n, String w) { return n + " " + w + (n == 1 ? "" : "s"); }

    // ---- For the screen

    JSONObject state() {
        try {
            JSONObject o = new JSONObject(); Plan p = plan; int[] sc = scan; long[] sp = space; long bytes = 0; Map<String, Song> all = songs; for (Song s : all.values()) bytes += s.size;
            for (String k : new String[] { "body", "firmware", "folder", "disc" }) o.put(k, text(k, ""));
            for (String k : new String[] { "auto", "lyrics", "covers", "all" }) o.put(k, flag(k, true));
            o.put("remove", flag("remove", false)).put("setup", flag("setup", false)).put("songs", all.size()).put("bytes", bytes).put("connected", connected).put("ready", ready).put("rev", rev);
            if (sc != null) o.put("scan", new JSONObject().put("done", sc[0]).put("total", sc[1]));
            if (sp != null && connected) o.put("free", sp[0]).put("size", sp[1]);
            if (p != null) o.put("plan", new JSONObject().put("songs", p.songs).put("files", p.copy.size()).put("bytes", p.bytes).put("remove", p.remove.size()).put("unplayable", p.unplayable).put("kept", p.kept));
            if (job != null) o.put("job", job); if (note != null) o.put("note", note);
            return o;
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    JSONArray albums() {
        boolean all = flag("all", true); Set<String> skip = names("skip"), picked = names("picked"), there = onDisc; Map<String, JSONObject> out = new LinkedHashMap<>();
        try {
            for (Song s : songs.values()) {
                JSONObject a = out.get(s.albumKey);
                if (a == null) out.put(s.albumKey, a = new JSONObject().put("key", s.albumKey).put("name", s.album).put("artist", s.albumArtist).put("year", s.year).put("art", s.id).put("on", wanted(s, all, skip, picked)).put("size", 0L).put("added", 0L).put("have", 0).put("songs", new JSONArray()));
                boolean have = there.contains(Rules.key(Rules.cardPath(s.rel)));
                a.put("size", a.getLong("size") + s.size).put("added", Math.max(a.getLong("added"), s.added)); if (have) a.put("have", a.getInt("have") + 1);
                a.getJSONArray("songs").put(new JSONObject().put("title", s.title).put("artist", s.artist).put("track", s.track).put("disc", s.disc).put("have", have));
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
        return new JSONArray(out.values());
    }
    Song byId(String id) { for (Song s : songs.values()) if (s.id.equals(id)) return s; return null; }

    // ---- Files of the app itself

    private JSONObject read(String name) {
        File f = new File(dir, name); if (!f.exists()) return new JSONObject();
        try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[(int) f.length()]; int n = 0, r; while (n < b.length && (r = in.read(b, n, b.length - n)) > 0) n += r; return new JSONObject(new String(b, 0, n, StandardCharsets.UTF_8)); }
        catch (IOException | JSONException e) { return new JSONObject(); }
    }
    private synchronized void write(String name, JSONObject o) {
        File tmp = new File(dir, name + ".tmp");
        try { try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(o.toString().getBytes(StandardCharsets.UTF_8)); out.getFD().sync(); } Files.move(tmp.toPath(), new File(dir, name).toPath(), StandardCopyOption.REPLACE_EXISTING); }
        catch (IOException e) { say("Couldn't save. Is your phone's storage full?", "warn"); }
    }
    private void saveManifest() { if (!manifestId.isEmpty()) write(manifestName(manifestId), manifest); }
    private void saveLibrary() {
        try {
            JSONArray a = new JSONArray();
            for (Song s : songs.values()) a.put(new JSONObject().put("uri", s.uri).put("rel", s.rel).put("size", s.size).put("mtime", s.mtime).put("added", s.added).put("title", s.title).put("artist", s.artist).put("albumArtist", s.albumArtist).put("album", s.album).put("track", s.track).put("disc", s.disc).put("year", s.year));
            write("library.json", new JSONObject().put("songs", a));
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private static Song song(JSONObject o) {
        if (o == null || o.optString("uri").isEmpty() || o.optString("rel").isEmpty()) return null;
        Song s = new Song(); s.uri = o.optString("uri"); s.rel = o.optString("rel"); s.size = o.optLong("size"); s.mtime = o.optLong("mtime"); s.added = o.optLong("added"); s.title = o.optString("title"); s.artist = o.optString("artist"); s.albumArtist = o.optString("albumArtist"); s.album = o.optString("album"); s.track = o.optInt("track"); s.disc = o.optInt("disc"); s.year = o.optInt("year");
        s.id = Integer.toHexString(s.uri.hashCode()) + Long.toHexString(s.size); return s;
    }
}
