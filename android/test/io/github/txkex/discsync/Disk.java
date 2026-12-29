package io.github.txkex.discsync;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** The music folder and the Disc as plain folders on a computer. */
final class Disk {
    static final class Music implements Phone {
        final Path root; Music(Path root) { this.root = root; }
        public List<Item> list() throws IOException {
            List<Item> out = new ArrayList<>();
            try (Stream<Path> s = Files.walk(root)) { for (Path p : s.filter(Files::isRegularFile).sorted().collect(Collectors.toList())) out.add(new Item(root.relativize(p).toString().replace('\\', '/'), p.toString(), Files.size(p), Files.getLastModifiedTime(p).toMillis())); }
            return out;
        }
        public InputStream open(String uri) throws IOException { return Files.newInputStream(Paths.get(uri)); }
        public Tags tags(Item i) { return new Tags(); }
    }
    static final class Drive implements Card {
        final Path root; final boolean whole; volatile boolean gone; volatile int slow, dieAfter = -1, full = -1; long[] space = { 40_000_000_000L, 64_000_000_000L };
        Drive(Path root, boolean whole) { this.root = root; this.whole = whole; }
        private Path at(String rel) { return rel.isEmpty() ? root : root.resolve(rel); }
        public boolean alive() { return !gone; }
        public Map<String, Long> list(String dir) throws IOException {
            if (gone) throw new IOException("ENODEV"); if (!Files.isDirectory(at(dir))) return null;
            Map<String, Long> out = new HashMap<>(); try (DirectoryStream<Path> s = Files.newDirectoryStream(at(dir))) { for (Path p : s) out.put(p.getFileName().toString(), Files.isDirectory(p) ? 0 : Files.size(p)); } return out;
        }
        public OutputStream create(String rel) throws IOException {
            if (gone) throw new IOException("ENODEV"); Files.createDirectories(at(rel).getParent()); OutputStream o = Files.newOutputStream(at(rel));
            return new FilterOutputStream(o) {
                @Override public void write(byte[] b, int off, int len) throws IOException {
                    if (dieAfter == 0) { gone = true; throw new IOException("EIO"); } if (dieAfter > 0) dieAfter--; if (full == 0) throw new IOException("write failed: ENOSPC (No space left on device)"); if (full > 0) full--;
                    if (slow > 0) try { Thread.sleep(slow); } catch (InterruptedException e) { throw new IOException(e); } o.write(b, off, len);
                }
            };
        }
        public void rename(String rel, String name) throws IOException { Files.move(at(rel), at(rel).resolveSibling(name)); }
        public void delete(String rel) throws IOException { if (gone) throw new IOException("ENODEV"); Files.deleteIfExists(at(rel)); }
        public void prune(String dir) { try { Files.deleteIfExists(at(dir)); } catch (IOException e) { /* not empty */ } }
        public long[] space() { return space; }
        public boolean whole() { return whole; }
    }
}
