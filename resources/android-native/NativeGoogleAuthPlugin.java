package com.kuafizamilazayaan.familydashboard;

import android.accounts.Account;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.UserRecoverableAuthException;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {
  private static final String DRIVE_READONLY_SCOPE = "https://www.googleapis.com/auth/drive.readonly";
  private static final String OAUTH_TOKEN_SCOPES = "oauth2:profile email " + DRIVE_READONLY_SCOPE;

  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private GoogleSignInAccount pendingAccount = null;

  private GoogleSignInClient buildClient() {
    GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
      .requestEmail()
      .requestScopes(new Scope(DRIVE_READONLY_SCOPE))
      .build();
    return GoogleSignIn.getClient(getActivity(), gso);
  }

  @PluginMethod
  public void signIn(PluginCall call) {
    Intent signInIntent = buildClient().getSignInIntent();
    startActivityForResult(call, signInIntent, "handleSignInResult");
  }

  @PluginMethod
  public void signOut(PluginCall call) {
    pendingAccount = null;
    buildClient()
      .signOut()
      .addOnCompleteListener(getActivity(), task -> call.resolve());
  }

  @PluginMethod
  public void getLastAccount(PluginCall call) {
    GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
    if (account == null || account.getAccount() == null) {
      call.resolve(new JSObject());
      return;
    }
    if (!GoogleSignIn.hasPermissions(account, new Scope(DRIVE_READONLY_SCOPE))) {
      call.resolve(new JSObject());
      return;
    }

    Account androidAccount = account.getAccount();
    executor.execute(() -> {
      try {
        String token = GoogleAuthUtil.getToken(getContext(), androidAccount, OAUTH_TOKEN_SCOPES);
        call.resolve(buildPayload(account, token));
      } catch (Exception ignored) {
        // Stay silent on background restore so user can tap Sign in manually if needed.
        call.resolve(new JSObject());
      }
    });
  }

  @ActivityCallback
  private void handleSignInResult(PluginCall call, ActivityResult result) {
    if (call == null) return;
    Intent data = result.getData();
    if (data == null) {
      call.reject("Sign-in cancelled.", "SIGN_IN_CANCELLED");
      return;
    }

    Task<GoogleSignInAccount> task = GoogleSignIn.getSignedInAccountFromIntent(data);
    try {
      GoogleSignInAccount account = task.getResult(ApiException.class);
      if (account == null || account.getAccount() == null) {
        call.reject("No Google account selected.", "NO_ACCOUNT");
        return;
      }
      pendingAccount = account;
      fetchTokenAndResolve(call, account, true);
    } catch (ApiException e) {
      int code = e.getStatusCode();
      if (code == GoogleSignInStatusCodes.SIGN_IN_CANCELLED) {
        call.reject("Sign-in cancelled.", "SIGN_IN_CANCELLED");
      } else if (code == 10) {
        call.reject(
          "Android SHA-1 fingerprint is not registered in Firebase project family-dashboard-a11bb yet.",
          "DEVELOPER_ERROR"
        );
      } else {
        call.reject("Google Sign-In failed (code " + code + ").", "API_" + code);
      }
    }
  }

  @ActivityCallback
  private void handleRecoverAuthResult(PluginCall call, ActivityResult result) {
    if (call == null) return;
    GoogleSignInAccount account = pendingAccount;
    if (result.getResultCode() != Activity.RESULT_OK || account == null) {
      pendingAccount = null;
      call.reject("Drive permission was cancelled.", "SIGN_IN_CANCELLED");
      return;
    }
    fetchTokenAndResolve(call, account, false);
  }

  private void fetchTokenAndResolve(PluginCall call, GoogleSignInAccount account, boolean allowRecover) {
    Account androidAccount = account.getAccount();
    if (androidAccount == null) {
      call.reject("Selected Google account is unavailable.", "NO_ACCOUNT");
      return;
    }

    executor.execute(() -> {
      try {
        String token = GoogleAuthUtil.getToken(getContext(), androidAccount, OAUTH_TOKEN_SCOPES);
        pendingAccount = null;
        call.resolve(buildPayload(account, token));
      } catch (UserRecoverableAuthException recoverable) {
        Intent recoverIntent = recoverable.getIntent();
        Activity activity = getActivity();
        if (allowRecover && recoverIntent != null && activity != null) {
          activity.runOnUiThread(() ->
            startActivityForResult(call, recoverIntent, "handleRecoverAuthResult")
          );
        } else {
          pendingAccount = null;
          call.reject("Could not obtain Google Drive permission.", "RECOVER_FAILED");
        }
      } catch (Exception e) {
        pendingAccount = null;
        call.reject("Failed to get Google Drive token: " + e.getMessage(), "TOKEN_ERROR");
      }
    });
  }

  private JSObject buildPayload(GoogleSignInAccount account, String accessToken) {
    JSObject payload = new JSObject();
    payload.put("email", account.getEmail() != null ? account.getEmail() : "");
    payload.put("displayName", account.getDisplayName() != null ? account.getDisplayName() : "");
    payload.put("photoUrl", account.getPhotoUrl() != null ? account.getPhotoUrl().toString() : "");
    payload.put("accessToken", accessToken != null ? accessToken : "");
    return payload;
  }

  @Override
  protected void handleOnDestroy() {
    executor.shutdownNow();
    super.handleOnDestroy();
  }
}
