package p.q;
import android.app.Activity; import android.os.Bundle; import android.util.Log; import android.webkit.*; import java.io.*;
public class M extends Activity {
  public void onCreate(Bundle b) { super.onCreate(b);
    WebView w = new WebView(this); setContentView(w); String u = getIntent().getStringExtra("u"); Log.i("PROBE", "open " + u);
    WebSettings s = w.getSettings(); s.setJavaScriptEnabled(true); s.setAllowFileAccess(true); s.setMediaPlaybackRequiresUserGesture(false);
    if (getIntent().hasExtra("uni")) { s.setAllowFileAccessFromFileURLs(true); s.setAllowUniversalAccessFromFileURLs(true); }
    w.setWebChromeClient(new WebChromeClient() {
      public void onPermissionRequest(PermissionRequest r) { Log.i("PROBE", "permission " + r.getOrigin() + " " + String.join(",", r.getResources())); r.grant(r.getResources()); }
      public boolean onConsoleMessage(ConsoleMessage m) { Log.i("PROBE", "js " + m.message()); return true; } });
    w.setWebViewClient(new WebViewClient() {
      public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        if (!"airclasp.test".equals(r.getUrl().getHost())) return null;
        String p = r.getUrl().getPath().substring(1);
        try { return new WebResourceResponse(p.endsWith("html") ? "text/html" : p.endsWith("js") ? "text/javascript" : p.endsWith("wasm") ? "application/wasm" : "application/octet-stream", null, getAssets().open(p)); }
        catch (IOException e) { return new WebResourceResponse("text/plain", null, 404, "Missing", null, null); } } });
    w.loadUrl(u); } }
