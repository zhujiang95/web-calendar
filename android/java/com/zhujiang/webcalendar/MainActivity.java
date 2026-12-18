package com.zhujiang.webcalendar;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.ValueCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/**
 * WebView 壳：加载 assets/www 下的日历应用，
 * 数据通过 localStorage 持久化在应用私有存储中。
 */
public class MainActivity extends Activity {

    private static final int FILE_CHOOSER_REQ = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // localStorage 必须开启，否则记录无法保存
        webView.addJavascriptInterface(new NativeBridge(), "AndroidBridge");
        // 事项照片：<input type="file"> 需要原生文件选择器配合
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                try {
                    Intent intent = params.createIntent();
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true); // 支持一次选多张
                    startActivityForResult(intent, FILE_CHOOSER_REQ);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQ && filePathCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData cd = data.getClipData();
                if (cd != null) { // 多选
                    results = new Uri[cd.getItemCount()];
                    for (int i = 0; i < cd.getItemCount(); i++) {
                        results[i] = cd.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) { // 单选
                    results = new Uri[]{data.getData()};
                }
            }
            filePathCallback.onReceiveValue(results);
            filePathCallback = null;
        } else {
            super.onActivityResult(requestCode, resultCode, data);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    /**
     * JS 调用的原生桥：把备份 JSON 写入应用私有目录下的 bak/ 文件夹。
     * （APK 安装目录本身只读，可写区域为应用数据目录 files/）
     */
    public class NativeBridge {

        @JavascriptInterface
        public String saveBackup(String json, String fileName) {
            try {
                File dir = new File(getFilesDir(), "bak");
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                File out = new File(dir, fileName);
                FileOutputStream fos = new FileOutputStream(out);
                fos.write(json.getBytes("UTF-8"));
                fos.close();
                return out.getAbsolutePath();
            } catch (IOException e) {
                return "备份失败：" + e.getMessage();
            }
        }

        /** 保存二进制文件（如 PDF），内容为 Base64 编码 */
        @JavascriptInterface
        public String saveBackupBase64(String base64, String fileName) {
            try {
                File dir = new File(getFilesDir(), "bak");
                if (!dir.exists()) {
                    dir.mkdirs();
                }
                File out = new File(dir, fileName);
                byte[] bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                FileOutputStream fos = new FileOutputStream(out);
                fos.write(bytes);
                fos.close();
                return out.getAbsolutePath();
            } catch (Exception e) {
                return "保存失败：" + e.getMessage();
            }
        }
    }
}
