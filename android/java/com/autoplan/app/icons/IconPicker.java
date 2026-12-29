package com.autoplan.app.icons;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.graphics.drawable.Drawable;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.Toast;

/** 在原生侧弹出“桌面图标”选择框，选择阿啵或小鲸日历。 */
public final class IconPicker {
    private IconPicker() {}

    public static void show(Activity activity) {
        show(activity, null);
    }

    public static void show(final Activity activity, final Runnable onApplied) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        try {
            RadioGroup list = new RadioGroup(activity);
            list.setOrientation(RadioGroup.VERTICAL);
            int padding = dp(activity, 20);
            list.setPadding(padding, dp(activity, 8), padding, 0);
            final RadioButton abo = row(activity, LauncherIcons.Icon.ABO, "阿啵");
            final RadioButton whale = row(activity, LauncherIcons.Icon.WHALE, "小鲸日历");
            list.addView(abo);
            list.addView(whale);
            list.check(LauncherIcons.current(activity) == LauncherIcons.Icon.ABO ? abo.getId() : whale.getId());
            new AlertDialog.Builder(activity)
                    .setTitle("桌面图标")
                    .setView(list)
                    .setNegativeButton("取消", null)
                    .setPositiveButton("应用", new DialogInterface.OnClickListener() {
                        @Override
                        public void onClick(DialogInterface dialog, int which) {
                            try {
                                LauncherIcons.Icon choice = whale.isChecked() ? LauncherIcons.Icon.WHALE : LauncherIcons.Icon.ABO;
                                LauncherIcons.apply(activity, choice);
                                if (onApplied != null) onApplied.run();
                                Toast.makeText(activity, "已应用，桌面可能需要一点时间刷新", Toast.LENGTH_SHORT).show();
                            } catch (RuntimeException error) {
                                report(activity, error);
                            }
                        }
                    }).show();
        } catch (RuntimeException error) {
            report(activity, error);
        }
    }

    private static RadioButton row(Activity activity, LauncherIcons.Icon icon, String label) {
        RadioButton row = new RadioButton(activity);
        row.setId(View.generateViewId());
        row.setText(label);
        row.setTextSize(16);
        row.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
        row.setMinHeight(dp(activity, 72));
        int pad = dp(activity, 12);
        row.setPadding(pad, 0, pad, 0);
        row.setCompoundDrawablePadding(pad);
        Drawable preview = LauncherIcons.info(activity, icon).loadIcon(activity.getPackageManager());
        if (preview != null) {
            int size = dp(activity, 48);
            preview.setBounds(0, 0, size, size);
            row.setCompoundDrawablesRelative(preview, null, null, null);
        }
        return row;
    }

    private static int dp(Activity activity, int dp) {
        return Math.round(dp * activity.getResources().getDisplayMetrics().density);
    }

    private static void report(Activity activity, RuntimeException error) {
        Log.e("LauncherIcons", "Cannot apply launcher icon", error);
        Toast.makeText(activity, "图标设置未完成，请稍后重试", Toast.LENGTH_LONG).show();
    }
}
