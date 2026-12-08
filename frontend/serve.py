import http.server, socketserver
PORT = 5500
Handler = http.server.SimpleHTTPRequestHandler
with socketserver.TCPServer(("", PORT), Handler) as httpd:
    print(f"Frontend en http://localhost:{PORT}")
    httpd.serve_forever()
