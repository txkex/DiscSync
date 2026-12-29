package io.github.txkex.discsync;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;
import org.json.JSONObject;

public final class CoreTest {
    static Path top; static int n, checks;
    Path music, disc, data; Core core; Disk.Drive drive;

    CoreTest() throws Exception {
        Path t = top.resolve("t" + n++); music = Files.createDirectories(t.resolve("music")); disc = Files.createDirectories(t.resolve("disc")); data = Files.createDirectories(t.resolve("data"));
        put(music, "Ann/One/01 First.flac", 300000); put(music, "Ann/One/01 First.lrc", 40); put(music, "Ann/One/cover.jpg", 900); put(music, "Ann/One/02 Second?.mp3".replace("?", "ü"), 5000);
        put(music, "Bo/Two/CD1/01 Third.opus", 7000); put(music, "Bo/Two/CD2/01 Fourth.flac", 8000); put(music, "notes.txt", 10);
        open(true);
    }
    void open(boolean whole) throws Exception { core = new Core(data.toFile(), () -> {}); core.option("firmware", "disco5"); drive = new Disk.Drive(disc, whole); core.phone(new Disk.Music(music), false); core.card(drive, "AB-12"); idle(); }
    static void put(Path root, String rel, int size) throws IOException { Path p = root.resolve(rel); Files.createDirectories(p.getParent()); byte[] b = new byte[size]; new Random(rel.hashCode() + size).nextBytes(b); Files.write(p, b); }
    void idle() throws Exception { for (int i = 0; i < 4; i++) core.work.submit(() -> {}).get(); }
    void sync() throws Exception { core.start(); idle(); }
    void rescan() throws Exception { core.scan(); idle(); }
    JSONObject plan() { return core.state().optJSONObject("plan"); }
    String note() { return core.state().getJSONObject("note").getString("text"); }
    static Map<String, String> tree(Path root) throws IOException { Map<String, String> m = new TreeMap<>(); try (Stream<Path> s = Files.walk(root)) { for (Path p : s.filter(Files::isRegularFile).collect(Collectors.toList())) m.put(root.relativize(p).toString().replace('\\', '/'), Arrays.hashCode(Files.readAllBytes(p)) + "/" + Files.getLastModifiedTime(p)); } return m; }
    static List<String> hashes(Path root, String under) throws IOException { List<String> l = new ArrayList<>(); for (Map.Entry<String, String> e : tree(root).entrySet()) if (e.getKey().startsWith(under)) l.add(e.getKey().substring(under.length()) + e.getValue().split("/")[0]); return l; }
    static void eq(Object want, Object got) { checks++; if (!Objects.equals(want, got)) throw new AssertionError("wanted " + want + "\n   got " + got); }

    static void copies() throws Exception {
        CoreTest t = new CoreTest(); Map<String, String> before = tree(t.music);
        eq(4, t.plan().getInt("songs")); eq(6, t.plan().getInt("files")); eq(4, t.core.state().getInt("songs")); eq(2, t.core.albums().length());
        t.sync(); eq("4 songs added, 1 lyrics added.", t.note()); eq(0, t.plan().getInt("files"));
        List<String> want = hashes(t.music, ""); want.removeIf(s -> s.startsWith("notes")); eq(want, hashes(t.disc, "Music/"));
        eq(2, t.core.albums().getJSONObject(0).getInt("have")); eq(before, tree(t.music));
        t.sync(); eq("Your Disc is up to date.", t.note());
        t.open(true); eq(0, t.plan().getInt("files")); eq(before, tree(t.music)); // after a restart
    }
    static void changes() throws Exception {
        CoreTest t = new CoreTest(); t.core.option("auto", false); t.sync(); put(t.music, "Ann/One/01 First.flac", 310000); put(t.music, "Cy/New/01 Fifth.mp3", 100); Files.delete(t.music.resolve("Bo/Two/CD2/01 Fourth.flac"));
        t.rescan(); eq(2, t.plan().getInt("songs")); eq(0, t.plan().getInt("remove"));
        t.sync(); eq(310000L, Files.size(t.disc.resolve("Music/Ann/One/01 First.flac"))); eq(true, Files.exists(t.disc.resolve("Music/Bo/Two/CD2/01 Fourth.flac")));
        t.core.option("remove", true); t.idle(); eq(1, t.plan().getInt("remove")); t.sync(); eq(false, Files.exists(t.disc.resolve("Music/Bo/Two/CD2"))); eq(true, Files.exists(t.disc.resolve("Music/Bo/Two/CD1/01 Third.opus")));
    }
    static void othersFiles() throws Exception { // what a computer put there is recognised, and never replaced or removed
        CoreTest t = new CoreTest(); put(t.disc, "Music/Bo/Two/CD2/01 fourth.FLAC", 8000); put(t.disc, "Music/Ann/One/01 First.flac", 299000); put(t.disc, "Music/Else/song.mp3", 50); put(t.disc, "Music/Ann/One/cover.jpg", 11);
        Map<String, String> mine = tree(t.disc); t.rescan(); eq(2, t.plan().getInt("songs")); eq(1, t.plan().getInt("kept")); t.core.option("remove", true); t.sync();
        Files.walk(t.music).filter(Files::isRegularFile).forEach(p -> p.toFile().delete()); put(t.music, "x.mp3", 5); t.rescan(); t.sync();
        Map<String, String> now = tree(t.disc); now.remove("Music/x.mp3"); eq(mine, now);
        t = new CoreTest(); t.sync(); put(t.disc, "Music/Ann/One/01 First.flac", 300111); t.rescan(); eq(0, t.plan().getInt("files")); // tags fixed by a computer
    }
    static void picks() throws Exception {
        CoreTest t = new CoreTest(); String ann = t.core.albums().getJSONObject(0).getString("key");
        t.core.album(ann, false); t.idle(); eq(2, t.plan().getInt("songs")); t.core.option("all", false); t.idle(); eq(0, t.plan().getInt("songs")); t.core.album(ann, true); t.idle(); eq(2, t.plan().getInt("songs"));
        t.core.option("lyrics", false); t.core.option("covers", false); t.idle(); eq(2, t.plan().getInt("files")); t.core.option("all", true); t.core.option("firmware", "stock"); t.core.album(ann, true); t.idle(); eq(1, t.plan().getInt("unplayable")); eq(3, t.plan().getInt("songs"));
        t.core.option("nonsense", 1); t.core.option("auto", "yes"); eq(true, t.core.state().getBoolean("auto"));
    }
    static void unplugged() throws Exception {
        CoreTest t = new CoreTest(); t.drive.dieAfter = 1; t.sync(); eq("The Disc was disconnected. Plug it back in to carry on.", t.note()); eq(false, t.core.state().getBoolean("connected")); eq(null, t.plan()); eq(false, t.core.busy());
        t.drive.gone = false; t.drive.dieAfter = -1; t.core.check(); t.idle(); t.idle(); eq(0, t.plan().getInt("files")); // plugged in again: it carries on by itself
        for (String f : tree(t.disc).keySet()) eq(false, f.endsWith(Core.PART)); eq(6, tree(t.disc).size());
    }
    static void full() throws Exception {
        CoreTest t = new CoreTest(); t.drive.space = new long[] { Core.RESERVE + 300000, 1L << 35 }; t.sync(); eq(true, t.note().contains("didn't fit.")); for (String f : tree(t.disc).keySet()) eq(false, f.endsWith(Core.PART));
        t = new CoreTest(); t.drive.space = null; t.drive.full = 1; t.sync(); eq(true, t.note().contains("didn't fit.")); for (String f : tree(t.disc).keySet()) eq(false, f.endsWith(Core.PART)); eq(false, t.core.state().has("free"));
    }
    static void stops() throws Exception {
        CoreTest t = new CoreTest(); t.drive.slow = 150; t.core.start(); Thread.sleep(250); eq(true, t.core.busy()); t.core.stop(); t.idle(); eq(true, t.note().startsWith("Stopped.")); eq(false, t.core.busy()); for (String f : tree(t.disc).keySet()) eq(false, f.endsWith(Core.PART));
        t.drive.slow = 0; t.sync(); eq(0, t.plan().getInt("files"));
    }
    static void places() throws Exception {
        CoreTest t = new CoreTest(); t.open(false); t.sync(); eq(true, Files.exists(t.disc.resolve("Ann/One/01 First.flac"))); // the Music folder itself was picked
        t = new CoreTest(); for (String f : Arrays.asList("Ann/One/01 First.flac", "Bo/Two/CD2/01 Fourth.flac")) { Files.createDirectories(t.disc.resolve(f).getParent()); Files.copy(t.music.resolve(f), t.disc.resolve(f)); }
        t.data = Files.createDirectories(t.data.resolve("new")); t.open(true); eq(2, t.plan().getInt("songs")); t.sync(); eq(false, Files.exists(t.disc.resolve("Music"))); // music already directly on the card
        eq("a_b/c__/d__.mp3", Rules.cardPath("a:b/c. /d?*.mp3")); eq("Ü/x.flac", Rules.cardPath("Ü/x.flac"));
    }
    static void unreadable() throws Exception { // a music folder that can't be read must not look empty
        CoreTest t = new CoreTest(); t.core.option("remove", true); t.sync(); Map<String, String> before = tree(t.disc); Files.move(t.music, t.music.resolveSibling("away")); t.rescan(); t.sync(); eq(before, tree(t.disc)); eq(4, t.core.state().getInt("songs"));
    }
    public static void main(String[] a) throws Exception {
        top = Files.createTempDirectory("discsync"); int bad = 0;
        for (String m : new String[] { "copies", "changes", "othersFiles", "picks", "unplugged", "full", "stops", "places", "unreadable" }) {
            try { CoreTest.class.getDeclaredMethod(m).invoke(null); System.out.println("ok " + m); } catch (java.lang.reflect.InvocationTargetException e) { bad++; System.out.println("FAILED " + m); e.getCause().printStackTrace(System.out); }
        }
        try (Stream<Path> s = Files.walk(top)) { s.sorted(Comparator.reverseOrder()).forEach(p -> p.toFile().delete()); }
        System.out.println(checks + " checks, " + bad + " failed"); System.exit(bad == 0 ? 0 : 1);
    }
}
