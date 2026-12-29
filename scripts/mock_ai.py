#!/usr/bin/env python3
"""本地模拟一个 OpenAI 兼容的 /chat/completions 接口，用于测试 AI 解析流程。"""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TASK_JSON = json.dumps({
    "title": "交报告",
    "minutes": 120,
    "deadline": "2027-01-01T18:00",
    "earliest": None,
    "priority": 3,
    "splittable": True,
    "fixedStart": None,
    "notes": "周五前交"
}, ensure_ascii=False)

AI_COURSES_JSON = json.dumps({
    "courses": [
        {"name": "AI高等数学", "day": 1, "startPeriod": 1, "endPeriod": 2, "start": None, "end": None,
         "weeks": list(range(1, 17)), "room": "AI-A101", "teacher": "AI张老师"},
        {"name": "AI大学英语", "day": 3, "startPeriod": 3, "endPeriod": 4, "start": None, "end": None,
         "weeks": list(range(2, 17, 2)), "room": "AI-外语楼203", "teacher": "AI李老师"}
    ]
}, ensure_ascii=False)

IMAGE_COURSES_JSON = json.dumps({
    "courses": [
        {"name": "图片课程", "day": 1, "startPeriod": 1, "endPeriod": 2, "start": None, "end": None,
         "weeks": list(range(1, 17)), "room": "图A", "teacher": "图老师"}
    ]
}, ensure_ascii=False)


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        length = int(self.headers.get('Content-Length') or 0)
        raw = self.rfile.read(length)
        try:
            body = json.loads(raw.decode('utf-8'))
        except Exception:
            body = {}
        messages = body.get('messages') or []
        last = ''
        system_text = ''
        has_image = False
        for m in messages:
            role = m.get('role')
            content = m.get('content')
            if role == 'system':
                system_text = str(content or '')
            if role == 'user':
                if isinstance(content, list):
                    has_image = any(isinstance(x, dict) and x.get('type') == 'image_url' for x in content)
                    last = ' '.join(str(x.get('text') or '') for x in content if isinstance(x, dict) and x.get('type') == 'text')
                else:
                    last = str(content or '')
        auth = self.headers.get('Authorization', '')
        if '触发失败' in last:
            self.send_response(500)
            self._cors()
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({"error": {"message": "mock failure"}}).encode())
            return
        if '课程表解析助手' in system_text:
            content = IMAGE_COURSES_JSON if has_image else AI_COURSES_JSON
            print('课程AI请求: model=%s auth=%s image=%s user=%s' % (body.get('model'), auth, has_image, last[:60]), flush=True)
        elif '只回复两个字母' in last:
            content = 'OK'
        else:
            content = TASK_JSON
            print('AI请求: model=%s auth=%s user=%s' % (body.get('model'), auth, last), flush=True)
        resp = {"id": "mock", "object": "chat.completion", "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}]}
        data = json.dumps(resp, ensure_ascii=False).encode('utf-8')
        self.send_response(200)
        self._cors()
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        pass


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8766
    print('mock AI on http://127.0.0.1:%d' % port, flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
