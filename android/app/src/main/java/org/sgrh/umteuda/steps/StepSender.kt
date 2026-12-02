package org.sgrh.umteuda.steps

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/** 연동 코드·마지막 전송 기록 저장 */
object Store {
    private const val P = "umteuda_steps"
    private fun prefs(ctx: Context) = ctx.getSharedPreferences(P, Context.MODE_PRIVATE)
    fun token(ctx: Context): String? = prefs(ctx).getString("token", null)
    fun setToken(ctx: Context, v: String?) = prefs(ctx).edit().apply { if (v == null) remove("token") else putString("token", v) }.apply()
    fun last(ctx: Context): String? = prefs(ctx).getString("last", null)
    fun setLast(ctx: Context, v: String?) = prefs(ctx).edit().apply { if (v == null) remove("last") else putString("last", v) }.apply()
}

/** Health Connect 에서 걸음 수를 읽어 움트다 서버로 보냄. 어제·오늘 두 날짜(밤늦게 걸은 걸음까지 다음 날 채움) */
object StepSender {
    const val ENDPOINT = "https://sgrh-health.vercel.app/api/steps"
    val ZONE: ZoneId = ZoneId.of("Asia/Seoul")
    val READ_STEPS: String = HealthPermission.getReadPermission(StepsRecord::class)

    data class Outcome(val ok: Boolean, val message: String, val unauthorized: Boolean = false, val retry: Boolean = false)

    suspend fun readSteps(client: HealthConnectClient, day: LocalDate): Long {
        val start = day.atStartOfDay(ZONE).toInstant()
        val dayEnd = day.plusDays(1).atStartOfDay(ZONE).toInstant()
        val now = Instant.now()
        val end = if (now.isBefore(dayEnd)) now else dayEnd
        // aggregate 는 폰·워치가 겹친 걸음을 Health Connect 가 알아서 한 번만 셈
        val r = client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, end)))
        return r[StepsRecord.COUNT_TOTAL] ?: 0L
    }

    suspend fun sendAll(ctx: Context): Outcome {
        val token = Store.token(ctx) ?: return Outcome(false, "연동 코드를 먼저 넣어 주세요.")
        if (HealthConnectClient.getSdkStatus(ctx) != HealthConnectClient.SDK_AVAILABLE) {
            return Outcome(false, "Health Connect를 쓸 수 없어요. 앱을 열어 안내를 따라 주세요.")
        }
        val client = HealthConnectClient.getOrCreate(ctx)
        if (READ_STEPS !in client.permissionController.getGrantedPermissions()) {
            return Outcome(false, "걸음 수 읽기 권한이 없어요. 앱에서 '저장하고 연결하기'를 다시 눌러 주세요.")
        }
        val today = LocalDate.now(ZONE)
        var lastMsg = ""
        for (day in listOf(today.minusDays(1), today)) {
            val steps = try { readSteps(client, day) } catch (e: Exception) {
                return Outcome(false, "걸음 수를 읽지 못했어요. (${e.javaClass.simpleName})")
            }
            if (steps <= 0L && day != today) continue
            val (code, body) = post(token, steps, day.toString())
            val msg = serverMessage(body)
            when {
                code == 401 -> return Outcome(false, msg ?: "연동 코드가 맞지 않아요. 움트다에서 새 코드를 받아 주세요.", unauthorized = true)
                code < 0 -> return Outcome(false, "인터넷에 연결되지 않았어요. 연결되면 다시 보내요.", retry = true)
                code !in 200..299 -> return Outcome(false, msg ?: "보내지 못했어요. ($code)", retry = code >= 500 || code == 429)
                else -> lastMsg = msg ?: "${day} ${steps}보를 보냈어요."
            }
        }
        val at = ZonedDateTime.now(ZONE).format(DateTimeFormatter.ofPattern("M월 d일 HH:mm"))
        Store.setLast(ctx, "$at · $lastMsg")
        return Outcome(true, lastMsg)
    }

    private fun serverMessage(body: String): String? =
        try { JSONObject(body).optString("message").ifBlank { null } } catch (_: Exception) { null }

    private suspend fun post(token: String, steps: Long, date: String): Pair<Int, String> = withContext(Dispatchers.IO) {
        try {
            val conn = (URL(ENDPOINT).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15000
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Authorization", "Bearer $token")
            }
            val payload = JSONObject().put("steps", steps).put("date", date).put("source", "android").toString()
            conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            conn.disconnect()
            code to text
        } catch (_: Exception) {
            -1 to ""
        }
    }
}
