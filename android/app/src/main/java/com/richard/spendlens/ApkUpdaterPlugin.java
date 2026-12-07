package com.richard.spendlens;

import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads the APK of a newer release and hands it to Android's installer.
 *
 * The installer screen is still shown — Android requires a person to confirm an
 * update that does not come from Play — but nothing has to be copied to the
 * phone or installed from a file manager: the app fetches, verifies the size and
 * launches the install intent itself.
 *
 * Only the release APK is fetched over HTTPS from GitHub; the file lands in the
 * app's own external files directory and is shared through the FileProvider the
 * Capacitor template already declares.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    /** Whether Android will let this app open the installer for a downloaded APK. */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject result = new JSObject();
        result.put("allowed", getContext().getPackageManager().canRequestPackageInstalls());
        result.put("version", installedVersion());
        result.put("packageName", getContext().getPackageName());
        call.resolve(result);
    }

    /** The installed versionName, read from the package (BuildConfig is not generated). */
    private String installedVersion() {
        try {
            return getContext()
                    .getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0)
                    .versionName;
        } catch (Exception error) {
            return "unknown";
        }
    }

    /** Sends the user to "Install unknown apps" for this app, where they grant it. */
    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the install settings: " + error.getMessage());
        }
    }

    /** Download the APK, then open the system installer on it. */
    @PluginMethod
    public void install(final PluginCall call) {
        final String url = call.getString("url");
        final String rawName = call.getString("fileName", "spendlens-update.apk");
        final String fileName = rawName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (url == null || url.isEmpty()) {
            call.reject("No APK URL was given.");
            return;
        }
        call.setKeepAlive(true);

        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                URL target = new URL(url);
                connection = (HttpURLConnection) target.openConnection();
                connection.setInstanceFollowRedirects(true);
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(60000);
                connection.setRequestProperty("User-Agent", "SpendLens-Android");
                connection.setRequestProperty("Accept", "application/octet-stream");
                connection.connect();

                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) {
                    fail(call, "GitHub answered " + status + " for the APK.");
                    return;
                }

                File dir = getContext().getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = getContext().getCacheDir();
                if (!dir.exists() && !dir.mkdirs()) {
                    fail(call, "Could not create the download folder.");
                    return;
                }

                File apk = new File(dir, fileName);
                // A truncated earlier attempt must never be handed to the installer.
                if (apk.exists() && !apk.delete()) {
                    fail(call, "Could not replace the previous download.");
                    return;
                }

                long total = connection.getContentLengthLong();
                long received = 0;
                byte[] buffer = new byte[64 * 1024];
                try (InputStream in = connection.getInputStream();
                     FileOutputStream out = new FileOutputStream(apk)) {
                    int read;
                    long lastReport = 0;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        received += read;
                        long now = System.currentTimeMillis();
                        if (now - lastReport > 200) {
                            lastReport = now;
                            emitProgress(received, total);
                        }
                    }
                    out.flush();
                }

                if (total > 0 && received != total) {
                    //noinspection ResultOfMethodCallIgnored
                    apk.delete();
                    fail(call, "The download stopped at " + received + " of " + total + " bytes.");
                    return;
                }

                emitProgress(received, total);
                launchInstaller(call, apk, fileName);
            } catch (Exception error) {
                fail(call, error.getMessage() == null ? "The download failed." : error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        }).start();
    }

    private void launchInstaller(final PluginCall call, final File apk, final String fileName) {
        getActivity().runOnUiThread(() -> {
            try {
                Uri uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);

                JSObject result = new JSObject();
                result.put("launched", true);
                result.put("fileName", fileName);
                result.put("bytes", apk.length());
                call.resolve(result);
            } catch (Exception error) {
                fail(call, "Android refused to open the installer: " + error.getMessage());
            }
        });
    }

    private void emitProgress(long received, long total) {
        JSObject event = new JSObject();
        event.put("received", received);
        event.put("total", total);
        notifyListeners("progress", event);
    }

    private void fail(final PluginCall call, final String message) {
        getActivity().runOnUiThread(() -> call.reject(message));
    }
}
