package com.portfolio.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 🐋 고래 백그라운드 확인 (v7.15~) — 앱이 닫혀 있어도 약 15분마다 하이퍼리퀴드 지갑들을 조회한다.
 * v7.16: 지갑 5곳 중 3곳 이상이 BTC 같은 방향(롱/숏)으로 새로 모이면 알림(합의 알림).
 *        지갑별 큰 전환(v7.15 기준)은 이력(whale_events)에만 남기고 알림은 띄우지 않는다.
 * 판정 기준·가이드 문구는 index.html의 whaleClassify / whaleConsensus / WHALE_EV와 같다 (바꾸면 둘 다 수정).
 * 직전 값(whale_snap·whale_cons)·이력(whale_events)은 JS와 같은 SharedPreferences("porto")를 써서 중복 알림을 막는다.
 */
public class WhaleWorker extends Worker {

    static final String CHANNEL = "whale_alert";
    static final String EXTRA_WHALE = "whale_alert";
    private static final String HL_INFO = "https://api.hyperliquid.xyz/info";
    // 앱이 아직 목록(whale_addrs)을 넘기지 않았을 때 쓰는 기본값 — index.html WHALES와 같게 유지
    private static final String[][] DEFAULT_WALLETS = {
        {"0xb317d2bc2d3d2df5fa441b5bae0ab9d8b07283ae", "트럼프 내부자 고래 (BitcoinOG)"},
        {"0x218a65e21eddeece7a9df38c6bbdd89f692b7da2", "고점 숏 고래 (7.8만 달러 진입)"},
        {"0x3ff54fd26855db3758d0b5ae7aed47440c47f705", "최대 BTC 숏 고래"},
        {"0xcf90cfecf74e631feea816d02e757c0c8e895c0e", "6.2만 숏 고래"},
        {"0x5d2822d7cf7f3aeefa3b92826645b5838b75caca", "바닥 롱 고래 (4.3만 달러 진입)"}
    };
    private static final double BIG = 10e6, FLIP = 5e6, REL = 0.4;
    private static final int CONS_N = 3;          // 합의: 3곳 이상
    private static final double BTC_MIN = 1e6;    // BTC 순포지션 $100만 미만은 중립

    public WhaleWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            check(getApplicationContext());
        } catch (Exception ignored) {
            // 네트워크 실패 등은 다음 주기에 다시 확인
        }
        return Result.success();
    }

    static void check(Context ctx) throws Exception {
        SharedPreferences prefs = ctx.getSharedPreferences("porto", Context.MODE_PRIVATE);
        JSONArray wallets;
        try {
            wallets = new JSONArray(prefs.getString("whale_addrs", "[]"));
        } catch (Exception e) {
            wallets = new JSONArray();
        }
        if (wallets.length() == 0) {
            for (String[] d : DEFAULT_WALLETS) wallets.put(new JSONObject().put("addr", d[0]).put("l", d[1]));
        }
        int total = 0, nl = 0, ns = 0;
        StringBuilder whoL = new StringBuilder(), whoS = new StringBuilder();
        for (int i = 0; i < wallets.length(); i++) {
            JSONObject w = wallets.getJSONObject(i);
            String addr = w.optString("addr");
            if (addr.isEmpty()) continue;
            String label = w.optString("l", addr);
            double[] ls;
            try {
                ls = fetchLongShort(addr);
            } catch (Exception e) {
                continue;   // 이 지갑만 건너뜀
            }
            total++;
            if (ls[3] >= BTC_MIN) { nl++; whoL.append(whoL.length() > 0 ? ", " : "").append(label); }
            else if (ls[3] <= -BTC_MIN) { ns++; whoS.append(whoS.length() > 0 ? ", " : "").append(label); }
            checkOne(prefs, addr, label, ls[0], ls[1], ls[2]);
        }
        if (total >= CONS_N) checkConsensus(ctx, prefs, wallets.length(), nl, ns, total - nl - ns,
            nl >= CONS_N ? whoL.toString() : ns >= CONS_N ? whoS.toString() : "");
    }

    // clearinghouseState → {롱 명목가 합, 숏 명목가 합, 조회 시각(ms), BTC 순포지션(롱 +, 숏 −)}
    private static double[] fetchLongShort(String addr) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(HL_INFO).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(("{\"type\":\"clearinghouseState\",\"user\":\"" + addr + "\"}").getBytes("UTF-8"));
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject j = new JSONObject(sb.toString());
            JSONArray ap = j.optJSONArray("assetPositions");
            double l = 0, s = 0, btc = 0;
            if (ap != null) {
                for (int i = 0; i < ap.length(); i++) {
                    JSONObject p = ap.getJSONObject(i).optJSONObject("position");
                    if (p == null) continue;
                    double szi = parse(p.optString("szi", "0"));
                    double val = Math.abs(parse(p.optString("positionValue", "0")));
                    if (szi > 0) l += val;
                    else if (szi < 0) s += val;
                    if ("BTC".equals(p.optString("coin"))) btc += szi > 0 ? val : szi < 0 ? -val : 0;
                }
            }
            return new double[]{l, s, j.optLong("time", System.currentTimeMillis()), btc};
        } finally {
            conn.disconnect();
        }
    }

    private static double parse(String v) {
        try { return Double.parseDouble(v); } catch (Exception e) { return 0; }
    }

    // 지갑별 큰 전환 → 이력에만 저장 (알림 없음)
    private static synchronized void checkOne(SharedPreferences prefs, String addr, String label,
                                              double l, double s, double t) throws Exception {
        JSONObject snap;
        try {
            snap = new JSONObject(prefs.getString("whale_snap", "{}"));
        } catch (Exception e) {
            snap = new JSONObject();
        }
        JSONObject prev = snap.optJSONObject(addr);
        snap.put(addr, new JSONObject().put("l", l).put("s", s).put("t", (long) t));
        prefs.edit().putString("whale_snap", snap.toString()).apply();
        if (prev == null) return;   // 첫 조회는 기준값만 저장

        String k = classify(prev.optDouble("l", 0), prev.optDouble("s", 0), l, s);
        if (k == null) return;

        addEvent(prefs, new JSONObject().put("t", System.currentTimeMillis()).put("addr", addr).put("label", label)
            .put("k", k).put("l", l).put("s", s).put("top", ""));
    }

    private static void addEvent(SharedPreferences prefs, JSONObject ev) throws Exception {
        JSONArray evs;
        try {
            evs = new JSONArray(prefs.getString("whale_events", "[]"));
        } catch (Exception e) {
            evs = new JSONArray();
        }
        JSONArray out = new JSONArray();
        out.put(ev);
        for (int i = 0; i < evs.length() && out.length() < 30; i++) out.put(evs.get(i));
        prefs.edit().putString("whale_events", out.toString()).apply();
    }

    // 합의: 직전 합의 방향(whale_cons)과 달라져 롱/숏 합의가 새로 생기면 알림. 첫 판단은 기준값만 저장
    private static synchronized void checkConsensus(Context ctx, SharedPreferences prefs, int count,
                                                    int nl, int ns, int nn, String who) throws Exception {
        String dir = nl >= CONS_N ? "long" : ns >= CONS_N ? "short" : "none";
        JSONObject prev = null;
        try {
            prev = new JSONObject(prefs.getString("whale_cons", "null"));
        } catch (Exception ignored) {
        }
        prefs.edit().putString("whale_cons", new JSONObject().put("dir", dir).put("L", nl).put("S", ns).put("N", nn)
            .put("t", System.currentTimeMillis()).toString()).apply();
        if (prev == null || dir.equals(prev.optString("dir")) || "none".equals(dir)) return;
        String k = "long".equals(dir) ? "cons_long" : "cons_short";
        String label = "고래 " + count + "곳 합의";
        addEvent(prefs, new JSONObject().put("t", System.currentTimeMillis()).put("k", k).put("label", label)
            .put("L", nl).put("S", ns).put("N", nn).put("top", who));
        String net = "BTC 롱 " + nl + " · 숏 " + ns + " · 중립 " + nn + " (지갑 " + (nl + ns + nn) + "곳)";
        String desc = "추적 중인 고래 " + count + "곳 중 " + CONS_N + "곳 이상이 BTC " + ("long".equals(dir) ? "롱" : "숏") + "으로 모였습니다.";
        notify(ctx, "🐋 " + ("long".equals(dir) ? "고래 롱 합의" : "고래 숏 합의") + " — " + label,
            net + "\n" + desc + "\n" + ("long".equals(dir) ? BUY_G : SELL_G));
    }

    // index.html whaleClassify와 같은 기준
    static String classify(double l0, double s0, double l1, double s1) {
        double n0 = l0 - s0, n1 = l1 - s1;
        if (n0 <= -FLIP && n1 >= FLIP) return "flip_long";
        if (n0 >= FLIP && n1 <= -FLIP) return "flip_short";
        if (s0 - s1 >= BIG && (s0 - s1) / s0 >= REL) return "short_cut";
        if (l0 - l1 >= BIG && (l0 - l1) / l0 >= REL) return "long_cut";
        if (s1 - s0 >= BIG && (s1 - s0) / Math.max(s0, 1) >= REL) return "short_add";
        if (l1 - l0 >= BIG && (l1 - l0) / Math.max(l0, 1) >= REL) return "long_add";
        return null;
    }

    private static final String BUY_G = "· 바로 사지 마세요. 고래는 다른 거래소에서 반대로 헤지하고 있을 수 있습니다.\n"
        + "· ① 직전 저항선 회복 ② 1시간봉 60선 위 유지 ③ 연준·CPI 같은 큰 이벤트 통과 — 셋이 맞을 때만 소액 분할 매수.\n"
        + "· 매수 전에 손절선(직전 저점 아래)부터 정하세요.";
    private static final String SELL_G = "· 신규 매수는 보류하세요.\n· 보유분은 손절선을 다시 확인하고, 반등 때 비중을 줄이세요.";

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "고래 알림", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("하이퍼리퀴드 고래 지갑들의 BTC 롱/숏 합의 알림");
            ch.enableVibration(true);
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    // 앱 안(JS NotifyBridge)과 백그라운드 확인이 함께 쓰는 알림
    static void notify(Context ctx, String title, String text) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return;
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class)
            .putExtra(EXTRA_WHALE, true)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 7, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String first = text.contains("\n") ? text.substring(0, text.indexOf('\n')) : text;
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(first)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(pi);
        try {
            NotificationManagerCompat.from(ctx).notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (SecurityException ignored) {
            // 알림 권한이 꺼져 있으면 조용히 넘어감 (앱 안 팝업은 그대로 뜸)
        }
    }
}
