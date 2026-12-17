package com.example.plain;

import android.app.Activity;
import android.os.Bundle;
import android.widget.TextView;
import dev.insightflow.InsightFlow;
import dev.insightflow.InsightFlowOptions;
import java.util.Collections;

/** Calls everything an app without AndroidX can call. */
public class PlainActivity extends Activity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    InsightFlow.start(this, "if_000000000000000000000000", "https://insights.example.com",
        new InsightFlowOptions().requireConsent(true).maskAllText(true).sampleRate(0.5));
    InsightFlow.setConsent(true);
    InsightFlow.screen("Plain", Collections.singletonMap("step", 1));
    InsightFlow.identify("user-42", Collections.singletonMap("plan", "pro"));
    InsightFlow.track("opened");
    InsightFlow.captureError(new IllegalStateException("Nothing to worry about"));
    TextView text = new TextView(this);
    InsightFlow.mask(text);
    setContentView(text);
    InsightFlow.flush();
  }

  @Override
  protected void onDestroy() {
    if (isFinishing()) InsightFlow.reset();
    super.onDestroy();
  }
}
