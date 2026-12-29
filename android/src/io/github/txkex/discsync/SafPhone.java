package io.github.txkex.discsync;

import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/** The music folder, through Android's file access. Opened for reading only. */
final class SafPhone implements Phone {
    private final Context app; private final Uri tree;
    SafPhone(Context app, Uri tree) { this.app = app; this.tree = tree; }

    @Override public List<Item> list() throws IOException {
        List<Item> out = new ArrayList<>(); Deque<String[]> dirs = new ArrayDeque<>(); dirs.add(new String[] { DocumentsContract.getTreeDocumentId(tree), "" });
        String[] cols = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED };
        while (!dirs.isEmpty()) {
            String[] d = dirs.remove();
            try (Cursor c = app.getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(tree, d[0]), cols, null, null, null)) {
                if (c == null) throw new IOException("Can't read " + d[1]);
                while (c.moveToNext()) {
                    String name = c.getString(1); if (name == null || name.startsWith(".") || name.startsWith("$")) continue;
                    String rel = Rules.join(d[1], name);
                    if (Document.MIME_TYPE_DIR.equals(c.getString(2))) dirs.add(new String[] { c.getString(0), rel });
                    else out.add(new Item(rel, DocumentsContract.buildDocumentUriUsingTree(tree, c.getString(0)).toString(), c.getLong(3), c.getLong(4)));
                }
            } catch (RuntimeException e) { throw new IOException(e); }
        }
        return out;
    }

    @Override public InputStream open(String uri) throws IOException {
        InputStream in = app.getContentResolver().openInputStream(Uri.parse(uri)); if (in == null) throw new FileNotFoundException(uri); return in;
    }

    @Override public Tags tags(Item item) {
        Tags t = new Tags(); MediaMetadataRetriever m = new MediaMetadataRetriever();
        try {
            m.setDataSource(app, Uri.parse(item.uri));
            t.title = get(m, MediaMetadataRetriever.METADATA_KEY_TITLE); t.artist = get(m, MediaMetadataRetriever.METADATA_KEY_ARTIST); t.albumArtist = get(m, MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST); t.album = get(m, MediaMetadataRetriever.METADATA_KEY_ALBUM);
            t.track = num(get(m, MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER)); t.disc = num(get(m, MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER)); t.year = num(get(m, MediaMetadataRetriever.METADATA_KEY_YEAR));
        } catch (RuntimeException e) { /* Android can't read this format: the folder names are used instead */ }
        finally { close(m); }
        return t;
    }
    private static String get(MediaMetadataRetriever m, int k) { String s = m.extractMetadata(k); return s == null ? "" : s; }
    private static int num(String s) { try { return Integer.parseInt(s.trim().replaceFirst("\\D.*$", "")); } catch (NumberFormatException e) { return 0; } }
    private static void close(MediaMetadataRetriever m) { try { m.release(); } catch (IOException | RuntimeException e) { /* nothing to do */ } }

    /** A small JPEG of a song's cover, from inside the song or from cover.jpg beside it. Null if there is none. */
    byte[] art(Core.Song s) {
        byte[] b = null; MediaMetadataRetriever m = new MediaMetadataRetriever();
        try { m.setDataSource(app, Uri.parse(s.uri)); b = m.getEmbeddedPicture(); } catch (RuntimeException e) { /* no picture */ } finally { close(m); }
        for (Item i : s.side) if (b == null && Rules.cover(Rules.name(i.rel)) && i.size < 32 << 20) try (InputStream in = open(i.uri)) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int r; while ((r = in.read(buf)) > 0) o.write(buf, 0, r); b = o.toByteArray(); } catch (IOException | RuntimeException e) { /* try the next */ }
        if (b == null) return null;
        BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(b, 0, b.length, o); int side = Math.min(o.outWidth, o.outHeight); if (side <= 0) return null;
        o.inJustDecodeBounds = false; o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, side / 480))); Bitmap p = BitmapFactory.decodeByteArray(b, 0, b.length, o); if (p == null) return null;
        ByteArrayOutputStream out = new ByteArrayOutputStream(); p.compress(Bitmap.CompressFormat.JPEG, 86, out); p.recycle(); return out.toByteArray();
    }
}
