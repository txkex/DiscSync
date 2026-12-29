package io.github.txkex.discsync;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** File names and formats. Follows lib/text.js and lib/firmware.js, so a Disc can be shared with DiscSync on a computer. */
final class Rules {
    static final Set<String> AUDIO = new HashSet<>(Arrays.asList("mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "ape", "wv", "aif", "aiff", "wma", "dsf", "dff"));
    private static final List<String> BASIC = Arrays.asList("mp3", "flac", "wav", "m4a"), MORE = Arrays.asList("mp3", "flac", "wav", "m4a", "aac", "ogg", "ape", "aif", "aiff", "wma");

    static String key(String rel) { return rel.toLowerCase(Locale.ROOT); }
    static String ext(String name) { int i = name.lastIndexOf('.'); return i < 0 || i < name.lastIndexOf('/') ? "" : name.substring(i + 1).toLowerCase(Locale.ROOT); }
    static String stem(String rel) { int i = rel.lastIndexOf('.'); return i <= rel.lastIndexOf('/') ? rel : rel.substring(0, i); }
    static String dir(String rel) { int i = rel.lastIndexOf('/'); return i < 0 ? "" : rel.substring(0, i); }
    static String name(String rel) { return rel.substring(rel.lastIndexOf('/') + 1); }
    static String join(String a, String b) { return a.isEmpty() ? b : b.isEmpty() ? a : a + "/" + b; }
    static boolean cover(String name) { return name.toLowerCase(Locale.ROOT).matches("(cover|folder|front)\\.(jpe?g|png)"); }
    static boolean lyrics(String name) { String e = ext(name); return e.equals("lrc") || e.equals("txt"); }

    /** A path as it is written on the card, which allows fewer characters than a phone does. */
    static String cardPath(String rel) {
        StringBuilder out = new StringBuilder();
        for (String s : rel.split("/")) {
            s = s.replaceAll("[<>:\"\\\\|?*\\x00-\\x1f]", "_");
            int end = s.length(); while (end > 0 && (s.charAt(end - 1) == '.' || s.charAt(end - 1) == ' ')) end--;
            if (out.length() > 0) out.append('/');
            out.append(s, 0, end); for (int i = end; i < s.length(); i++) out.append('_');
        }
        return out.toString();
    }

    static boolean plays(String firmware, String ext) {
        switch (firmware) {
            case "stock": return MORE.contains(ext) || ext.equals("dsf") || ext.equals("dff");
            case "disco4": return MORE.contains(ext) || ext.equals("opus") || ext.equals("dsf") || ext.equals("dff");
            case "disco5": case "discfw": return MORE.contains(ext) || ext.equals("opus") || ext.equals("wv");
            default: return BASIC.contains(ext);
        }
    }
    private Rules() {}
}
