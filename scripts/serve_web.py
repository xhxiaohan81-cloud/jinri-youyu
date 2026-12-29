#!/usr/bin/env python3
"""为「今日有鱼」提供本机静态服务（默认只监听 127.0.0.1）。

用法：
    python3 scripts/serve_web.py [站点目录] [端口]
示例：
    python3 scripts/serve_web.py . 8765
"""
import argparse
import functools
import http.server
import os
import socketserver


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.webmanifest': 'application/manifest+json; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
    }

    def end_headers(self):
        # 开发期不缓存静态文件；离线缓存交给 Service Worker 管理
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Service-Worker-Allowed', '/')
        super().end_headers()

    def log_message(self, fmt, *args):
        print('[youyu] %s - %s' % (self.address_string(), fmt % args), flush=True)


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser(description='今日有鱼 PWA 本地静态服务器')
    parser.add_argument('directory', nargs='?', default=repo_root, help='站点目录（默认仓库根目录）')
    parser.add_argument('port', nargs='?', type=int, default=8765, help='端口（默认 8765）')
    parser.add_argument('--bind', default='127.0.0.1', help='监听地址（默认 127.0.0.1）')
    args = parser.parse_args()
    directory = os.path.abspath(args.directory)
    handler = functools.partial(Handler, directory=directory)
    with Server((args.bind, args.port), handler) as httpd:
        print('Serving %s at http://%s:%d/' % (directory, args.bind, args.port), flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
