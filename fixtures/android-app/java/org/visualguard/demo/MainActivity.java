// VisualGuard acceptance fixture: an Android screen with deliberate defects.
package org.visualguard.demo;

import android.app.Activity;
import android.os.Bundle;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private FrameLayout root;

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private <T extends android.view.View> T add(T view, int x, int y, int width, int height) {
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(dp(width), dp(height));
        params.leftMargin = dp(x);
        params.topMargin = dp(y);
        root.addView(view, params);
        return view;
    }

    private Button button(String text, int x, int y, int width, int height) {
        Button button = new Button(this);
        button.setText(text);
        return add(button, x, y, width, height);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        setContentView(root);
        EditText named = new EditText(this);
        named.setHint("Customer name");
        add(named, 16, 90, 240, 56);
        add(new EditText(this), 16, 160, 240, 56);          // defect: no label (A11Y-002)
        button("", 16, 230, 64, 56);                        // defect: no accessible name (A11Y-001)
        button("Save draft", 16, 300, 140, 56);
        button("Preview", 80, 310, 140, 56);                // defect: overlaps Save draft (LAY-003)
        button("x", 280, 230, 24, 24);                      // defect: touch target too small (LAY-007)
        button("Details", 16, 390, 140, 56).setOnClickListener(v -> {
            TextView text = new TextView(this);
            text.setText("Details opened");
            add(text, 16, 560, 240, 40);
        });
        button("Crash", 180, 390, 140, 56).setOnClickListener(v -> { throw new IllegalStateException("deliberate fixture crash"); });
    }
}
