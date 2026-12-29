package com.autoplan.app.icons;

import android.annotation.TargetApi;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.os.Build;

import java.util.Arrays;

import static android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DEFAULT;
import static android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
import static android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
import static android.content.pm.PackageManager.DONT_KILL_APP;

/** Two launcher aliases for the same entry activity. Never disable the activity itself. */
public final class LauncherIcons {
    private LauncherIcons() {}

    public enum Icon {
        ABO(".launcher.Abo", true), WHALE(".launcher.Whale", false);
        final String suffix;
        final boolean defaultEnabled;
        Icon(String suffix, boolean defaultEnabled) {
            this.suffix = suffix;
            this.defaultEnabled = defaultEnabled;
        }
        ComponentName component(Context context) {
            String id = context.getPackageName();
            return new ComponentName(id, id + suffix);
        }
    }

    @SuppressWarnings("deprecation")
    static ActivityInfo info(Context context, Icon icon) {
        // MATCH_DISABLED_COMPONENTS is the new name for GET_DISABLED_COMPONENTS.
        try {
            return context.getPackageManager().getActivityInfo(
                    icon.component(context), PackageManager.MATCH_DISABLED_COMPONENTS);
        } catch (PackageManager.NameNotFoundException missing) {
            throw new IllegalStateException("Missing launcher alias " + icon.suffix, missing);
        }
    }

    private static boolean enabled(Context context, Icon icon) {
        int state = context.getPackageManager().getComponentEnabledSetting(icon.component(context));
        return state == COMPONENT_ENABLED_STATE_DEFAULT
                ? icon.defaultEnabled : state == COMPONENT_ENABLED_STATE_ENABLED;
    }

    /** Read the actual OS override. The dialog also repairs a partially completed older switch. */
    public static synchronized Icon current(Context context) {
        return enabled(context, Icon.WHALE) && !enabled(context, Icon.ABO) ? Icon.WHALE : Icon.ABO;
    }

    public static synchronized void apply(Context context, Icon desired) {
        if (desired == null) throw new IllegalArgumentException("Select an icon");
        Icon previous = desired == Icon.ABO ? Icon.WHALE : Icon.ABO;
        ActivityInfo nextInfo = info(context, desired);
        ActivityInfo oldInfo = info(context, previous);
        if (nextInfo.targetActivity == null || !nextInfo.targetActivity.equals(oldInfo.targetActivity)
                || !nextInfo.exported || !oldInfo.exported) {
            throw new IllegalStateException("Check launcher aliases and target activity");
        }
        boolean nextOn = enabled(context, desired);
        boolean oldOn = enabled(context, previous);
        if (nextOn && !oldOn) return;

        PackageManager pm = context.getPackageManager();
        ComponentName next = desired.component(context);
        ComponentName old = previous.component(context);
        if (Build.VERSION.SDK_INT >= 33) {
            Api33.switchBoth(pm, next, old);
        } else {
            // A failure between calls can leave two icons. Never remove the last working one.
            if (!nextOn) pm.setComponentEnabledSetting(next, COMPONENT_ENABLED_STATE_ENABLED, DONT_KILL_APP);
            if (!enabled(context, desired)) throw new IllegalStateException("New alias not enabled");
            if (oldOn) pm.setComponentEnabledSetting(old, COMPONENT_ENABLED_STATE_DISABLED, DONT_KILL_APP);
        }
        if (!enabled(context, desired) || enabled(context, previous)) {
            throw new IllegalStateException("Launcher icon change incomplete");
        }
    }

    @TargetApi(33)
    private static final class Api33 {
        static void switchBoth(PackageManager pm, ComponentName next, ComponentName old) {
            pm.setComponentEnabledSettings(Arrays.asList(
                    new PackageManager.ComponentEnabledSetting(next, COMPONENT_ENABLED_STATE_ENABLED, DONT_KILL_APP),
                    new PackageManager.ComponentEnabledSetting(old, COMPONENT_ENABLED_STATE_DISABLED, DONT_KILL_APP)
            ));
        }
    }
}
