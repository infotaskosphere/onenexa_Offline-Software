package in.onenexa.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Saving and printing documents (invoices, quotations, ledgers, exports). Android's web view does neither by itself.
 * The web app asks through frontend/src/lib/mobileDocuments.js.
 */
@CapacitorPlugin(name = "OneNexaDocuments")
public class OneNexaDocuments extends Plugin {

    // Kept while Android's print screen reads from it.
    private WebView printing;

    private static String fileName(String name) {
        String clean = name == null ? "" : name.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1f]+", "_").replaceAll("^[\\s.]+|[\\s.]+$", "");
        if (clean.length() > 120) clean = clean.substring(clean.length() - 120);
        return clean.isEmpty() ? "OneNexa document" : clean;
    }

    private void print(WebView view, String title) {
        PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        PrintAttributes a4 = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
        manager.print(title, view.createPrintDocumentAdapter(title), a4);
    }

    /** A document given as HTML: Android's print screen, where "Save as PDF" is one of the printers. */
    @PluginMethod
    public void printDocument(PluginCall call) {
        final String html = call.getString("html");
        if (html == null) { call.reject("No document"); return; }
        final String title = fileName(call.getString("title"));
        getActivity().runOnUiThread(() -> {
            // Scripts stay off: this view only lays the document out.
            printing = new WebView(getActivity());
            printing.setWebViewClient(new WebViewClient() {
                private boolean sent;

                @Override
                public void onPageFinished(WebView view, String url) {
                    if (sent) return;
                    sent = true;
                    print(view, title);
                    call.resolve();
                }
            });
            printing.loadDataWithBaseURL("https://onenexa.in/", html, "text/html", "UTF-8", null);
        });
    }

    /** The page on screen (the app's own Print buttons). */
    @PluginMethod
    public void printPage(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            print(getBridge().getWebView(), fileName(call.getString("title")));
            call.resolve();
        });
    }

    /** An exported or downloaded file, into the phone's Downloads folder. */
    @PluginMethod
    public void saveFile(PluginCall call) {
        String data = call.getString("data");
        if (data == null) { call.reject("No file"); return; }
        String name = fileName(call.getString("name"));
        String mime = call.getString("mime", "application/octet-stream");
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime.split(";")[0]);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("No place to save");
                try (OutputStream out = resolver.openOutputStream(uri)) { out.write(bytes); }
                // Android adds "(1)" when the name is taken; report the name it used.
                try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
                    if (c != null && c.moveToFirst()) name = c.getString(0);
                }
            } else {
                // Android 8 and 9: the app's own Downloads folder, which needs no storage permission.
                File file = new File(getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name);
                try (OutputStream out = new FileOutputStream(file)) { out.write(bytes); }
            }
            JSObject result = new JSObject();
            result.put("name", name);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not save the file", e);
        }
    }
}
