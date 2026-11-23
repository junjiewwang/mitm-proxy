package proxy

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func newProxyWithOpts(t *testing.T, opts ...ProxyOption) *ForwardProxy {
	t.Helper()
	p, err := NewForwardProxy(&ProxyConfig{CertDir: t.TempDir()}, opts...)
	if err != nil {
		t.Fatalf("NewForwardProxy: %v", err)
	}
	return p
}

func TestWithHTTPClientOverridesDefault(t *testing.T) {
	custom := &http.Client{Timeout: 2 * time.Second}
	p := newProxyWithOpts(t, WithHTTPClient(custom))
	if p.httpClient != custom {
		t.Fatal("WithHTTPClient did not override the default client")
	}
}

func TestWithHTTPClientNilKeepsDefault(t *testing.T) {
	p := newProxyWithOpts(t, WithHTTPClient(nil))
	if p.httpClient == nil {
		t.Fatal("default client lost after WithHTTPClient(nil)")
	}
}

func TestHandleHTTPFiltersHopByHop(t *testing.T) {
	var got http.Header
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = r.Header.Clone()
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	p := newProxyWithOpts(t)
	req := httptest.NewRequest(http.MethodPost, upstream.URL+"/v1/traces", strings.NewReader("payload"))
	req.Header.Set("Proxy-Connection", "Keep-Alive")
	req.Header.Set("Connection", "keep-alive")
	req.Header.Set("Authorization", "Bearer test-token")
	req.Header.Set("Content-Type", "application/json")

	w := httptest.NewRecorder()
	p.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", w.Code)
	}
	if got == nil {
		t.Fatal("upstream did not receive the request")
	}
	if got.Get("Proxy-Connection") != "" || got.Get("Connection") != "" {
		t.Errorf("hop-by-hop headers forwarded: %v", got)
	}
	if got.Get("Authorization") != "Bearer test-token" {
		t.Errorf("Authorization not preserved: %q", got.Get("Authorization"))
	}
	if got.Get("Content-Type") != "application/json" {
		t.Errorf("Content-Type not preserved: %q", got.Get("Content-Type"))
	}
}
