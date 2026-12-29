package io.github.txkex.discsync;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Map;

/** The Disc. Paths are relative to the folder that was picked, with "/" between folders. */
interface Card {
    boolean alive();
    /** File sizes by name, or null if there is no such folder. */
    Map<String, Long> list(String dir) throws IOException;
    /** Closing the stream must make sure the file has reached the card. */
    OutputStream create(String rel) throws IOException;
    void rename(String rel, String name) throws IOException;
    void delete(String rel) throws IOException;
    /** Removes a folder only if it is empty. */
    void prune(String dir) throws IOException;
    /** Free and total bytes, or null if the phone won't say. */
    long[] space();
    /** True if the whole card was picked, not a folder on it. */
    boolean whole();
}
