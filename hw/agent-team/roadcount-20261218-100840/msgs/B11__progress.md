# B11 progress
- 11:5x อ่าน spec + B09 (rc_common/eval_val) + B10 (cluster.sh: /v1/detect multipart image+name, kill-gpu1) แล้ว
- กำลังเขียน ai/eval/eval_hidden.py → ai/loadgen/{loadgen,summarize,failover}.py → dashboard/
- 11:55 เสร็จ: ai/eval/eval_hidden.py · ai/loadgen/{loadgen,summarize,failover,mock_nginx}.py · dashboard/{agent,serve,capture}.py + index.html + make_timelapse.sh + README.md
- ตรวจแล้ว: py_compile ผ่านทุกไฟล์ · eval_hidden กับ mock (12 รายการ ×2 รุ่น, check PASS, ปฏิเสธการส่งซ้ำ, 401 → answer null) · loadgen (ORDER[(u+j)%len] ไม่ผิดเลย 2572 คำขอ, หยุดหลังไม่ผ่าน 2 ขั้นติดกัน, 1 ขั้นเต็ม 10+60 s summary ตรงกับการคำนวณอิสระ) · failover (หยุด GPU1 กลางรอบ, x_upstream "a, b" ตามจริง, error [40,90)=0) · dashboard render 1280×720 ด้วย Playwright
- ยังไม่ได้ทดสอบ: GPU จริง, หน้า Vast.ai จริง (capture.py ต้องใช้ playwright + storage state)
