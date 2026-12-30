package com.autoplan.app;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import com.autoplan.app.icons.IconPicker;
import com.autoplan.app.icons.LauncherIcons;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://appassets.androidplatform.net/index.html";
    private static final int FILE_CHOOSER_CODE = 1001;
    private static final int NOTIFICATION_PERMISSION_CODE = 1002;
    private static final String PREFS = "autoplan";
    private static final String POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#F4F2EC"));
        window.setNavigationBarColor(Color.parseColor("#F4F2EC"));
        if (Build.VERSION.SDK_INT >= 23) {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F4F2EC"));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && HOST.equals(uri.getHost())) return serveAsset(uri);
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                if (HOST.equals(uri.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    // ignore
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
                    if (!prefs.getBoolean("notif_asked", false)) {
                        prefs.edit().putBoolean("notif_asked", true).apply();
                        requestPermissions(new String[]{POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_CODE);
                    }
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_CODE);
                    return true;
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
            }
        });

        webView.loadUrl(START_URL);
    }

    private WebResourceResponse serveAsset(Uri uri) {
        String path = uri.getPath();
        if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
        if (path.contains("..")) return notFound();
        String assetName = "www" + path;
        try {
            InputStream is = getAssets().open(assetName);
            String mime = mimeFor(path);
            boolean textual = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("xml");
            return new WebResourceResponse(mime, textual ? "utf-8" : null, is);
        } catch (IOException e) {
            return notFound();
        }
    }

    private WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
    }

    private static String mimeFor(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_CODE) {
            if (filePathCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK && data != null) {
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == NOTIFICATION_PERMISSION_CODE) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            notifyJsPermission(granted);
        }
    }

    private void notifyJsPermission(final boolean granted) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                            "window.__onNativeNotificationPermission && window.__onNativeNotificationPermission(" + (granted ? "true" : "false") + ")",
                            null);
                }
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(function(){try{return !!(window.__nativeBack && window.__nativeBack());}catch(e){return false;}})()",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (!"true".equals(value)) finish();
                    }
                });
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private String saveDownload(String name, String content, String mime) throws Exception {
        byte[] data = content.getBytes(StandardCharsets.UTF_8);
        String safeName = (name == null || name.trim().isEmpty() ? "autoplan.txt" : name.trim())
                .replaceAll("[\\\\/:*?\"<>|]", "_");
        String cleanMime = (mime == null || mime.trim().isEmpty()) ? "application/octet-stream" : mime.split(";")[0].trim();
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, cleanMime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/今日有鱼");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("无法在下载目录创建文件");
            OutputStream os = getContentResolver().openOutputStream(uri);
            if (os == null) throw new IOException("无法写入文件");
            try {
                os.write(data);
            } finally {
                os.close();
            }
            values.clear();
            values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(uri, values, null, null);
            return "已保存到 下载/今日有鱼";
        }
        File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("无法创建目录");
        File file = new File(dir, safeName);
        FileOutputStream fos = new FileOutputStream(file);
        try {
            fos.write(data);
        } finally {
            fos.close();
        }
        return "已保存到 " + file.getAbsolutePath();
    }

    private static String readHttpBody(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            byte[] buffer = new byte[4096];
            int n;
            while ((n = in.read(buffer)) != -1) out.write(buffer, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (Exception e) { /* ignore */ }
        }
    }

    private String nativeAiPost(String urlStr, String headersJson, String body) {
        JSONObject result = new JSONObject();
        HttpURLConnection connection = null;
        try {
            URL url = new URL(urlStr);
            String protocol = url.getProtocol();
            if (!"http".equals(protocol) && !"https".equals(protocol)) throw new IOException("只支持 HTTP/HTTPS");
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(120000);
            connection.setDoOutput(true);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "JinriYouyu/1.3");
            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject headers = new JSONObject(headersJson);
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    if ("content-length".equalsIgnoreCase(key) || "host".equalsIgnoreCase(key)) continue;
                    connection.setRequestProperty(key, headers.optString(key, ""));
                }
            }
            byte[] payload = (body == null ? "" : body).getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(payload.length);
            OutputStream os = connection.getOutputStream();
            try { os.write(payload); } finally { os.close(); }
            int status = connection.getResponseCode();
            InputStream is = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            String text = readHttpBody(is);
            result.put("ok", status >= 200 && status < 300);
            result.put("status", status);
            result.put("body", text);
        } catch (Exception e) {
            try {
                result.put("ok", false);
                result.put("status", 0);
                result.put("error", e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
            } catch (Exception ignored) { /* ignore */ }
        } finally {
            if (connection != null) connection.disconnect();
        }
        return result.toString();
    }

    private class Bridge {
        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }

        @JavascriptInterface
        public void setReminders(String json) {
            ReminderScheduler.update(MainActivity.this, json);
        }

        @JavascriptInterface
        public String getNotificationStatus() {
            if (Build.VERSION.SDK_INT >= 33) {
                if (checkSelfPermission(POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return "granted";
                boolean asked = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("notif_asked", false);
                return asked ? "denied" : "default";
            }
            if (Build.VERSION.SDK_INT >= 24) {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                return (nm != null && nm.areNotificationsEnabled()) ? "granted" : "denied";
            }
            return "granted";
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT >= 33) {
                        if (checkSelfPermission(POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                            notifyJsPermission(true);
                            return;
                        }
                        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("notif_asked", true).apply();
                        requestPermissions(new String[]{POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_CODE);
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= 24) {
                        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                        if (nm != null && nm.areNotificationsEnabled()) {
                            notifyJsPermission(true);
                            return;
                        }
                    }
                    Toast.makeText(MainActivity.this, "请在系统设置里允许本应用发送通知", Toast.LENGTH_LONG).show();
                    try {
                        Intent intent;
                        if (Build.VERSION.SDK_INT >= 26) {
                            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                        } else {
                            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                            intent.setData(Uri.parse("package:" + getPackageName()));
                        }
                        startActivity(intent);
                    } catch (Exception e) {
                        // ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveFile(final String name, final String content, final String mime) {
            try {
                final String message = saveDownload(name, content, mime);
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
                    }
                });
            } catch (final Exception e) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, "保存失败：" + e.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            }
        }

        @JavascriptInterface
        public void aiPost(final String url, final String headersJson, final String body, final String requestId) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    final String payload = nativeAiPost(url, headersJson, body);
                    runOnUiThread(new Runnable() {
                        @Override
                        public void run() {
                            if (webView == null) return;
                            String js = "window.__onNativeAIResponse && window.__onNativeAIResponse("
                                    + JSONObject.quote(requestId) + "," + JSONObject.quote(payload) + ");";
                            webView.evaluateJavascript(js, null);
                        }
                    });
                }
            }, "AutoPlanAiHttp").start();
        }

        @JavascriptInterface
        public void setSystemBars(final String bg, final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        int color = Color.parseColor(bg);
                        getWindow().setStatusBarColor(color);
                        getWindow().setNavigationBarColor(color);
                        View decor = getWindow().getDecorView();
                        int flags = decor.getSystemUiVisibility();
                        if (Build.VERSION.SDK_INT >= 23) {
                            if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                            else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        }
                        if (Build.VERSION.SDK_INT >= 26) {
                            if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                            else flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                        }
                        decor.setSystemUiVisibility(flags);
                    } catch (Exception e) {
                        // ignore
                    }
                }
            });
        }

        @JavascriptInterface
        public String getLauncherIcon() {
            return LauncherIcons.current(MainActivity.this) == LauncherIcons.Icon.WHALE ? "WHALE" : "ABO";
        }

        @JavascriptInterface
        public void pickLauncherIcon() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    IconPicker.show(MainActivity.this, new Runnable() {
                        @Override
                        public void run() {
                            if (webView != null) {
                                webView.evaluateJavascript("window.__onLauncherIconChanged && window.__onLauncherIconChanged()", null);
                            }
                        }
                    });
                }
            });
        }
    }
}
