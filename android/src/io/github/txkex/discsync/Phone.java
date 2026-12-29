package io.github.txkex.discsync;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;

/** The music folder on the phone. It can only be read: there is no way to change, rename or delete anything here. */
interface Phone {
    class Item {
        final String rel, uri; final long size, mtime;
        Item(String rel, String uri, long size, long mtime) { this.rel = rel; this.uri = uri; this.size = size; this.mtime = mtime; }
    }
    class Tags { String title = "", artist = "", albumArtist = "", album = ""; int track, disc, year; }

    /** Every file in the folder. Throws if any part can't be read, so a hiccup never looks like deleted music. */
    List<Item> list() throws IOException;
    InputStream open(String uri) throws IOException;
    Tags tags(Item item);
}
