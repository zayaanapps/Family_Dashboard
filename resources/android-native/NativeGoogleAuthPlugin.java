package com.zayaanapps.familydashboard;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.auth.api.signin.GoogleSignInStatusCodes;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.tasks.Task;

@CapacitorPlugin(name = "NativeGoogleAuth")
public class NativeGoogleAuthPlugin extends Plugin {
  private GoogleSignInClient buildClient() {
    GoogleSignInOptions gso = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
      .requestEmail()
      .requestProfile()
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
    buildClient()
      .signOut()
      .addOnCompleteListener(getActivity(), task -> call.resolve());
  }

  @PluginMethod
  public void getLastAccount(PluginCall call) {
    GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
    if (account == null || (account.getEmail() == null && account.getDisplayName() == null)) {
      call.resolve(new JSObject());
      return;
    }
    call.resolve(buildPayload(account));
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
      if (account == null || (account.getEmail() == null && account.getDisplayName() == null)) {
        call.reject("No Google account selected.", "NO_ACCOUNT");
        return;
      }
      call.resolve(buildPayload(account));
    } catch (ApiException e) {
      int code = e.getStatusCode();
      if (code == GoogleSignInStatusCodes.SIGN_IN_CANCELLED) {
        call.reject("Sign-in cancelled.", "SIGN_IN_CANCELLED");
      } else if (code == 10) {
        call.reject(
          "Android SHA-1 fingerprint is not registered in Firebase Console yet.",
          "DEVELOPER_ERROR"
        );
      } else {
        call.reject("Google Sign-In failed (code " + code + ").", "API_" + code);
      }
    }
  }

  private JSObject buildPayload(GoogleSignInAccount account) {
    JSObject payload = new JSObject();
    payload.put("email", account.getEmail() != null ? account.getEmail() : "");
    payload.put("displayName", account.getDisplayName() != null ? account.getDisplayName() : "");
    payload.put("photoUrl", account.getPhotoUrl() != null ? account.getPhotoUrl().toString() : "");
    payload.put("accessToken", "");
    return payload;
  }
}
