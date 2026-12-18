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
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 🐋 고래 백그라운드 확인 (v7.15~) — 앱이 닫혀 있어도 약 15분마다 보조 지갑(하이퍼리퀴드)을 조회한다.
 * v7.17: 메인 신호는 집단 지표(index.html wcol*, 하루 단위·앱 안에서만 갱신)로 바뀌어 지갑 합의 알림은 없앴다.
 *        지갑별 큰 전환(v7.15 기준)은 이력(whale_events)에만 남기고 알림은 띄우지 않는다.
 * 판정 기준은 index.html의 whaleClassify와 같다 (바꾸면 둘 다 수정).
 * 직전 값(whale_snap)·이력(whale_events)은 JS와 같은 SharedPreferences("porto")를 쓴다.
 * notify()는 앱 안 알림(JS NotifyBridge → MainActivity)도 함께 쓴다.
 * v7.19: 집단 지표 롱/숏/관망 전환도 백그라운드에서 확인(checkCol) — 8시간에 1번, index.html wcolSignal·wcolCheck와 같은 기준.
 */
public class WhaleWorker extends Worker {

    static final String CHANNEL = "whale_alert";
    static final String EXTRA_WHALE = "whale_alert";
    private static final String HL_INFO = "https://api.hyperliquid.xyz/info";
    // 앱이 아직 목록(whale_addrs)을 넘기지 않았을 때 쓰는 기본값 — index.html WHALES와 같게 유지
    private static final String[][] DEFAULT_WALLETS = {
        {"0xb317d2bc2d3d2df5fa441b5bae0ab9d8b07283ae", "트럼프 내부자 고래 (BitcoinOG)"}
    };
    private static final double BIG = 10e6, FLIP = 5e6, REL = 0.4;
    // 집단 지표 (index.html WCOL_* 와 같게 유지)
    private static final String BTCD = "https://bitcoin-data.com/v1/hodl-waves-supply?startday=";
    private static final String CM = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowInExNtv,FlowOutExNtv&frequency=1d&page_size=100&start_time=";
    private static final String[] LTH_BANDS = {"age_6m_1y", "age_1y_2y", "age_2y_3y", "age_3y_4y", "age_4y_5y", "age_5y_7y", "age_7y_10y", "age_10y"};
    private static final double NET7 = 10000, LTH_PCT = 0.5;
    private static final long COL_EVERY = 8 * 3600_000L;   // bitcoin-data 하루 15회 한도: 백그라운드는 하루 3회(1회 호출씩)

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
            checkOne(prefs, addr, label, ls[0], ls[1], ls[2]);
        }
        try {
            checkCol(ctx, prefs);
        } catch (Exception ignored) {
            // 다음 주기에 다시
        }
    }

    // ── 집단 지표 백그라운드 확인 ──
    private static String ymd(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(ms));
    }

    private static String addDays(String d, int n) throws Exception {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(f.parse(d).getTime() + n * 86400_000L));
    }

    private static String get(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        try {
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            return sb.toString();
        } finally {
            conn.disconnect();
        }
    }

    // [{d,v}] 날짜순 (JS wcolSeries/wcolCm 결과와 같은 모양)
    private static JSONArray lthSeries(String body) throws Exception {
        Object o = body.trim().startsWith("[") ? new JSONArray(body) : new JSONArray().put(new JSONObject(body));
        JSONArray a = (JSONArray) o;
        List<JSONObject> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.optJSONObject(i);
            if (x == null) continue;
            String d = x.optString("d", "");
            if (d.length() < 10) continue;
            double t = 0;
            int n = 0;
            for (String k : LTH_BANDS) {
                double v = parse(x.optString(k, ""));
                if (x.has(k) && !Double.isNaN(v)) { t += v; n++; }
            }
            if (n > 0) out.add(new JSONObject().put("d", d.substring(0, 10)).put("v", t));
        }
        out.sort((p, q) -> p.optString("d").compareTo(q.optString("d")));
        JSONArray r = new JSONArray();
        for (JSONObject x : out) r.put(x);
        return r;
    }

    private static JSONArray netSeries(String body) throws Exception {
        JSONArray data = new JSONObject(body).optJSONArray("data"), r = new JSONArray();
        if (data == null) return r;
        for (int i = 0; i < data.length(); i++) {
            JSONObject x = data.getJSONObject(i);
            String d = x.optString("time", "");
            if (d.length() < 10) continue;
            double in = parse(x.optString("FlowInExNtv", "x")), out = parse(x.optString("FlowOutExNtv", "x"));
            if (!x.has("FlowInExNtv") || !x.has("FlowOutExNtv")) continue;
            r.put(new JSONObject().put("d", d.substring(0, 10)).put("v", in - out));
        }
        return r;
    }

    // JS wcolChg(arr,30).pct — 마지막 날 대비 days일 전(그 날 이전 가장 가까운 값) 변화 %
    private static Double chgPct(JSONArray a, int days) throws Exception {
        if (a.length() < 2) return null;
        JSONObject last = a.getJSONObject(a.length() - 1);
        String t = addDays(last.getString("d"), -days);
        JSONObject base = null;
        for (int i = 0; i < a.length(); i++) if (a.getJSONObject(i).getString("d").compareTo(t) <= 0) base = a.getJSONObject(i);
        if (base == null) return null;
        double b = base.getDouble("v");
        return b != 0 ? (last.getDouble("v") - b) / b * 100 : 0.0;
    }

    // JS wcolNet(arr,7).sum
    private static Double netSum(JSONArray a, int days) throws Exception {
        if (a.length() == 0) return null;
        String from = addDays(a.getJSONObject(a.length() - 1).getString("d"), -days);
        double s = 0;
        int n = 0;
        for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.getJSONObject(i);
            if (x.getString("d").compareTo(from) > 0) { s += x.getDouble("v"); n++; }
        }
        return n > 0 ? s : null;
    }

    private static int sc(Double v, double th) { return v >= th ? 1 : v <= -th ? -1 : 0; }

    static synchronized void checkCol(Context ctx, SharedPreferences prefs) throws Exception {
        long now = System.currentTimeMillis();
        JSONObject col;
        try { col = new JSONObject(prefs.getString("whale_col", "{}")); } catch (Exception e) { col = new JSONObject(); }
        // 앱이 최근에 받았거나(그때 앱이 판단·알림) 백그라운드가 최근에 확인했으면 건너뜀
        if (now - col.optLong("at", 0) < COL_EVERY || now - prefs.getLong("whale_col_bg_at", 0) < COL_EVERY) return;
        prefs.edit().putLong("whale_col_bg_at", now).apply();
        String start = addDays(ymd(now + 9 * 3600_000L), -60);
        JSONArray lth = new JSONArray(), net = new JSONArray();
        try { lth = lthSeries(get(BTCD + start)); } catch (Exception ignored) { }
        try { net = netSeries(get(CM + start)); } catch (Exception ignored) { }
        // 받은 항목만 앱 저장소에 반영 (at은 그대로 → 앱의 12시간 갱신·주소 수·잔고는 영향 없음)
        if (lth.length() > 1) col.put("lth", lth);
        if (net.length() > 1) col.put("net", net);
        prefs.edit().putString("whale_col", col.toString()).apply();

        JSONArray L = col.optJSONArray("lth"), N = col.optJSONArray("net");
        Double l30 = L == null ? null : chgPct(L, 30), n7 = N == null ? null : netSum(N, 7);
        if (l30 == null || n7 == null) return;   // 보류
        int sn = sc(-n7, NET7), sl = sc(l30, LTH_PCT), score = sn + sl;
        String dir = score >= 2 ? "acc" : score <= -2 ? "dist" : "neutral";

        JSONObject prev = null;
        try { prev = new JSONObject(prefs.getString("whale_col_sig", "null")); } catch (Exception ignored) { }
        prefs.edit().putString("whale_col_sig", new JSONObject().put("dir", dir).put("score", score).put("t", now).toString()).apply();
        String pd = prev == null ? null : prev.optString("dir", null);
        if (pd == null || pd.equals(dir)) return;
        if ("neutral".equals(dir) && !"acc".equals(pd) && !"dist".equals(pd)) return;

        String k = "acc".equals(dir) ? "col_acc" : "dist".equals(dir) ? "col_dist" : "col_flat";
        String mk = sn > 0 ? "▲" : sn < 0 ? "▼" : "·", ml = sl > 0 ? "▲" : sl < 0 ? "▼" : "·";
        String txt = "거래소 순유출 7일 " + mk + " · 장기보유 잔고 30일 " + ml + " (점수 " + (score > 0 ? "+" : "") + score + "/2)";
        addEvent(prefs, new JSONObject().put("t", now).put("k", k).put("label", "고래 집단 지표")
            .put("score", score).put("txt", txt).put("from", pd));
        String title = "col_acc".equals(k) ? "고래 매집 우세 · BTC 롱 의견"
            : "col_dist".equals(k) ? "고래 분산 우세 · BTC 숏 의견" : "고래 신호 해제 · 포지션 정리";
        String guide = "col_acc".equals(k) ? "거래소 순유출과 장기보유 증가가 함께 나왔습니다. 손절선부터 정하고 소액 분할로."
            : "col_dist".equals(k) ? "거래소 순유입과 장기보유 감소가 함께 나왔습니다. 신규 매수 보류, 보유분 손절선 확인."
            : "두 항목 방향이 엇갈립니다. 롱/숏 포지션은 정리하고 다음 신호까지 관망.";
        notify(ctx, "🐋 " + title + " — 고래 집단 지표", txt + "\n" + guide);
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

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "고래 알림", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("고래 집단 지표 롱·숏·관망 전환 알림");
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
