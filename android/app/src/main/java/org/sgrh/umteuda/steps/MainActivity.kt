package org.sgrh.umteuda.steps

import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/**
 * 움트다 걸음 수 — 갤럭시(삼성 헬스 → Health Connect)의 걸음 수를 움트다로 보내는 작은 앱.
 * 1) 움트다에서 받은 연동 코드 넣기 → 2) 걸음 수 권한 허용 → 이후 2시간마다 자동 전송
 */
class MainActivity : ComponentActivity() {
    private val hcPackage = "com.google.android.apps.healthdata"
    private lateinit var status: TextView
    private lateinit var codeInput: EditText
    private lateinit var lastView: TextView
    private lateinit var permLauncher: ActivityResultLauncher<Set<String>>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        permLauncher = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
            if (StepSender.READ_STEPS in granted) {
                SyncWorker.schedule(this)
                sendNow()
            } else {
                setStatus("걸음 수 권한을 허용해야 보낼 수 있어요. '저장하고 연결하기'를 다시 눌러 주세요.", error = true)
            }
        }
        setContentView(buildUi())
        handleLink(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleLink(intent)
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    /** 움트다 웹의 '갤럭시 앱에 코드 넣기' 버튼(umteuda://link?code=…)으로 열리면 코드를 채워 넣음 */
    private fun handleLink(intent: Intent?) {
        val code = intent?.data?.takeIf { it.scheme == "umteuda" }?.getQueryParameter("code")?.trim()
        if (!code.isNullOrEmpty()) {
            codeInput.setText(code)
            setStatus("연동 코드를 받아 왔어요. '저장하고 연결하기'를 눌러 주세요.")
        }
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private val ink = Color.parseColor("#202D29")
    private val sub = Color.parseColor("#7B8780")
    private val paper = Color.parseColor("#F6F4EE")

    private fun buildUi(): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(32), dp(20), dp(24))
            setBackgroundColor(paper)
        }
        box.addView(TextView(this).apply {
            text = "움트다 걸음 수"
            textSize = 26f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(ink)
        })
        box.addView(TextView(this).apply {
            text = "갤럭시 걸음 수를 움트다로 보내 줘요."
            textSize = 15f
            setTextColor(sub)
            setPadding(0, dp(4), 0, dp(20))
        })
        status = TextView(this).apply {
            textSize = 15f
            setTextColor(ink)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            setBackgroundColor(Color.WHITE)
        }
        box.addView(status)

        box.addView(label("연동 코드"))
        codeInput = EditText(this).apply {
            hint = "umt_로 시작하는 코드"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            isSingleLine = true
            textSize = 14f
            typeface = Typeface.MONOSPACE
        }
        box.addView(codeInput)
        box.addView(button("저장하고 연결하기", primary = true) { saveAndConnect() })
        box.addView(button("지금 보내기") { sendNow() })

        lastView = TextView(this).apply {
            textSize = 13f
            setTextColor(sub)
            setPadding(0, dp(12), 0, dp(12))
        }
        box.addView(lastView)

        box.addView(label("처음 한 번만"))
        box.addView(TextView(this).apply {
            textSize = 14f
            setTextColor(ink)
            setLineSpacing(0f, 1.3f)
            text = "1. 삼성 헬스 › 설정 › Health Connect에서 삼성 헬스가 걸음 수를 보내도록 허용\n" +
                "2. 움트다 › 홈 › 걸음 수 › 연동 코드 받기 → '갤럭시 앱에 코드 넣기' (또는 코드를 위 칸에 붙여 넣기)\n" +
                "3. '저장하고 연결하기' → 걸음 수 읽기 허용 (백그라운드 읽기도 허용)\n" +
                "이후에는 2시간마다 알아서 보내요. 배터리 절전 목록에서 이 앱을 빼 두면 더 잘 보내요."
        })
        box.addView(button("연동 해제") {
            Store.setToken(this, null)
            Store.setLast(this, null)
            SyncWorker.cancel(this)
            codeInput.setText("")
            lastView.text = ""
            setStatus("연동을 해제했어요. 더 이상 보내지 않아요.")
        })
        return ScrollView(this).apply { addView(box); setBackgroundColor(paper) }
    }

    private fun label(t: String) = TextView(this).apply {
        text = t
        textSize = 13f
        setTypeface(typeface, Typeface.BOLD)
        setTextColor(sub)
        setPadding(0, dp(20), 0, dp(4))
    }

    private fun button(t: String, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
        text = t
        textSize = 16f
        isAllCaps = false
        if (primary) {
            setBackgroundColor(ink)
            setTextColor(Color.parseColor("#D8F36A"))
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(52)).apply { topMargin = dp(10) }
        gravity = Gravity.CENTER
        setOnClickListener { onClick() }
    }

    private fun setStatus(t: String, error: Boolean = false) {
        status.text = t
        status.setTextColor(if (error) Color.parseColor("#B3261E") else ink)
    }

    private fun refresh() {
        Store.token(this)?.let { if (codeInput.text.isNullOrBlank()) codeInput.setText(it) }
        lastView.text = Store.last(this)?.let { "마지막 전송: $it" } ?: ""
        when (HealthConnectClient.getSdkStatus(this, hcPackage)) {
            HealthConnectClient.SDK_UNAVAILABLE -> {
                setStatus("이 휴대폰은 Health Connect를 쓸 수 없어요. (안드로이드 9 이상 필요)", error = true); return
            }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                setStatus("Health Connect를 먼저 설치·업데이트해야 해요. '저장하고 연결하기'를 누르면 설치 화면으로 가요.", error = true); return
            }
        }
        if (Store.token(this) == null) { setStatus("움트다에서 받은 연동 코드를 넣어 주세요."); return }
        lifecycleScope.launch {
            val granted = HealthConnectClient.getOrCreate(this@MainActivity).permissionController.getGrantedPermissions()
            if (StepSender.READ_STEPS in granted) setStatus("연결됐어요. 2시간마다 걸음 수를 보내요.")
            else setStatus("걸음 수 권한이 필요해요. '저장하고 연결하기'를 눌러 주세요.", error = true)
        }
    }

    private fun saveAndConnect() {
        val code = codeInput.text.toString().trim()
        if (!code.startsWith("umt_") || code.length < 20) {
            setStatus("연동 코드가 아니에요. 움트다 › 홈 › 걸음 수에서 받은 umt_로 시작하는 코드를 넣어 주세요.", error = true)
            return
        }
        Store.setToken(this, code)
        when (HealthConnectClient.getSdkStatus(this, hcPackage)) {
            HealthConnectClient.SDK_UNAVAILABLE -> { refresh(); return }
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> {
                val uri = Uri.parse("market://details?id=$hcPackage&url=healthconnect%3A%2F%2Fonboarding")
                try { startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending")) } catch (_: Exception) {
                    setStatus("플레이스토어에서 'Health Connect'를 설치해 주세요.", error = true)
                }
                return
            }
        }
        lifecycleScope.launch {
            val client = HealthConnectClient.getOrCreate(this@MainActivity)
            val perms = mutableSetOf(StepSender.READ_STEPS)
            // 화면을 닫아도 읽으려면 '백그라운드 읽기' 권한(지원하는 폰만)
            if (client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) {
                perms += HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
            }
            val granted = client.permissionController.getGrantedPermissions()
            if (granted.containsAll(perms)) {
                SyncWorker.schedule(this@MainActivity)
                sendNow()
            } else {
                permLauncher.launch(perms)
            }
        }
    }

    private fun sendNow() {
        setStatus("보내는 중…")
        lifecycleScope.launch {
            val r = StepSender.sendAll(this@MainActivity)
            setStatus(r.message, error = !r.ok)
            if (r.ok) lastView.text = Store.last(this@MainActivity)?.let { "마지막 전송: $it" } ?: ""
        }
    }
}
