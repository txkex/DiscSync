package io.github.txkex.discsync;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.os.storage.StorageManager;
import android.os.storage.StorageVolume;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.SyncFailedException;
import java.util.HashMap;
import java.util.Map;

/** The Disc, through Android's file access. Only the folder that was picked can be reached. */
final class SafCard implements Card {
    private static final class Child { String id, name; long size; boolean dir; }
    private final Context app; private final ContentResolver files; private final Uri tree; private final String root;
    private final Map<String, String> dirs = new HashMap<>(); // folder ids by path

    SafCard(Context app, Uri tree) { this.app = app; this.tree = tree; files = app.getContentResolver(); root = DocumentsContract.getTreeDocumentId(tree); }
    static String volume(Uri tree) { return DocumentsContract.getTreeDocumentId(tree).split(":")[0]; }

    private Uri uri(String id) { return DocumentsContract.buildDocumentUriUsingTree(tree, id); }
    private Map<String, Child> children(String id) throws IOException {
        Map<String, Child> out = new HashMap<>();
        try (Cursor c = files.query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, id), new String[] { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_SIZE, Document.COLUMN_MIME_TYPE }, null, null, null)) {
            if (c == null) throw new IOException("Can't read the Disc");
            while (c.moveToNext()) { Child x = new Child(); x.id = c.getString(0); x.name = c.getString(1); x.size = c.getLong(2); x.dir = Document.MIME_TYPE_DIR.equals(c.getString(3)); if (x.name != null) out.put(Rules.key(x.name), x); }
        } catch (RuntimeException e) { throw new IOException(e); }
        return out;
    }
    private String dir(String rel, boolean make) throws IOException {
        if (rel.isEmpty()) return root;
        String k = Rules.key(rel), id = dirs.get(k); if (id != null) return id;
        String up = dir(Rules.dir(rel), make); if (up == null) return null;
        Child c = children(up).get(Rules.key(Rules.name(rel)));
        if (c != null && !c.dir) throw new IOException("A file is in the way: " + rel);
        id = c != null ? c.id : make ? DocumentsContract.getDocumentId(make(up, Document.MIME_TYPE_DIR, Rules.name(rel))) : null;
        if (id != null) dirs.put(k, id); return id;
    }
    private Uri make(String parent, String type, String name) throws IOException {
        try {
            Uri u = DocumentsContract.createDocument(files, uri(parent), type, name); if (u == null) throw new IOException("Can't write to the Disc");
            return named(u, name);
        } catch (RuntimeException e) { throw new IOException(e); }
    }
    /** Android may quietly pick another name. Such a file would never be found again, so it isn't kept. */
    private Uri named(Uri u, String name) throws IOException {
        String real = null; try (Cursor c = files.query(u, new String[] { Document.COLUMN_DISPLAY_NAME }, null, null, null)) { if (c != null && c.moveToFirst()) real = c.getString(0); }
        if (real != null && !Rules.key(real).equals(Rules.key(name))) { DocumentsContract.deleteDocument(files, u); throw new IOException("This name can't be used on the Disc: " + name); }
        return u;
    }
    private Child find(String rel) throws IOException { String d = dir(Rules.dir(rel), false); return d == null ? null : children(d).get(Rules.key(Rules.name(rel))); }

    @Override public boolean alive() {
        boolean ok = false;
        try (Cursor c = files.query(uri(root), new String[] { Document.COLUMN_DOCUMENT_ID }, null, null, null)) { ok = c != null && c.moveToFirst(); } catch (RuntimeException e) { /* not connected */ }
        if (!ok) dirs.clear(); return ok;
    }
    @Override public Map<String, Long> list(String rel) throws IOException {
        String id = dir(rel, false); if (id == null) return null;
        Map<String, Long> out = new HashMap<>(); for (Child c : children(id).values()) out.put(c.name, c.size); return out;
    }
    @Override public OutputStream create(String rel) throws IOException {
        String d = dir(Rules.dir(rel), true); Child old = children(d).get(Rules.key(Rules.name(rel)));
        try {
            if (old != null) DocumentsContract.deleteDocument(files, uri(old.id));
            ParcelFileDescriptor fd = files.openFileDescriptor(make(d, "application/octet-stream", Rules.name(rel)), "w"); if (fd == null) throw new FileNotFoundException(rel);
            return new ParcelFileDescriptor.AutoCloseOutputStream(fd) {
                private boolean closed;
                @Override public void close() throws IOException { if (closed) return; closed = true; try { getFD().sync(); } catch (SyncFailedException e) { /* the size is checked afterwards */ } finally { super.close(); } }
            };
        } catch (RuntimeException e) { throw new IOException(e); }
    }
    @Override public void rename(String rel, String name) throws IOException {
        Child c = find(rel); if (c == null) throw new FileNotFoundException(rel);
        try { Uri u = DocumentsContract.renameDocument(files, uri(c.id), name); if (u != null) named(u, name); } catch (RuntimeException e) { throw new IOException(e); }
    }
    @Override public void delete(String rel) throws IOException {
        Child c = find(rel); if (c == null) return; if (c.dir) throw new IOException("Not a file: " + rel);
        try { if (!DocumentsContract.deleteDocument(files, uri(c.id))) throw new IOException("Can't delete " + rel); } catch (RuntimeException e) { throw new IOException(e); }
    }
    @Override public void prune(String rel) throws IOException {
        String id = rel.isEmpty() ? null : dir(rel, false); if (id == null || !children(id).isEmpty()) return; // deleting a folder here would take its files too
        try { DocumentsContract.deleteDocument(files, uri(id)); } catch (RuntimeException e) { throw new IOException(e); } finally { dirs.remove(Rules.key(rel)); }
    }
    @Override public long[] space() {
        String id = volume(tree); File at = new File("/storage/" + id);
        if (Build.VERSION.SDK_INT >= 30) for (StorageVolume v : app.getSystemService(StorageManager.class).getStorageVolumes()) if (id.equalsIgnoreCase(v.getUuid()) && v.getDirectory() != null) at = v.getDirectory();
        try { StatFs s = new StatFs(at.getPath()); return s.getTotalBytes() > 0 ? new long[] { s.getAvailableBytes(), s.getTotalBytes() } : null; } catch (RuntimeException e) { return null; }
    }
    @Override public boolean whole() { return root.endsWith(":"); }
}
