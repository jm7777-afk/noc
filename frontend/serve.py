import http.server, socketserver
HOST = "127.0.0.1"
PORT = 5500
Handler = http.server.SimpleHTTPRequestHandler
with socketserver.TCPServer((HOST, PORT), Handler) as httpd:
    print(f"Frontend local en http://localhost:{PORT}")
    httpd.serve_forever()
