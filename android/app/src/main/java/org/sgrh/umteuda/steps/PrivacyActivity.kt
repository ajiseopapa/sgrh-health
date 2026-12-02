package org.sgrh.umteuda.steps

import android.app.Activity
import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView

/** Health Connect 권한 창의 '이 앱이 데이터를 쓰는 방식' 안내 */
class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (20 * resources.displayMetrics.density).toInt()
        val text = TextView(this).apply {
            setPadding(pad, pad * 2, pad, pad)
            textSize = 16f
            text = """
                움트다 걸음 수 — 개인정보 안내

                • 읽는 것: Health Connect의 '걸음 수'만 읽어요. 다른 건강 정보는 읽지 않아요.
                • 보내는 곳: 세계로병원 직원 건강 앱 '움트다'(sgrh-health.vercel.app) 하나뿐이에요.
                • 보내는 내용: 날짜별 걸음 수 합계(오늘·어제)와 직원 본인이 넣은 연동 코드.
                • 쓰임: 움트다 화면에 내 걸음 수를 보여 주는 데만 써요.
                • 그만두기: 이 앱에서 '연동 해제'를 누르거나, 움트다 › 홈 › 걸음 수에서 '연동 끊기'를 누르면 더 이상 보내지 않아요. 앱을 지워도 돼요.
            """.trimIndent()
        }
        setContentView(ScrollView(this).apply { addView(text) })
    }
}
