package api

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/ai-grid-cloud/ai-grid-provider-console/bff/internal/hubauth"
	"github.com/ai-grid-cloud/ai-grid-provider-console/bff/internal/identity"
)

func TestHubAuthChecksOSACAdminBeforeStartingAFlow(t *testing.T) {
	svc, err := hubauth.New(hubauth.Config{
		OAuthURL:      "https://oauth.example",
		ClientID:      "grid",
		RedirectURL:   "https://grid.example/oauth/callback",
		ReturnDefault: "https://ui.example/extensions/ai-grid/monitoring",
		APIURL:        "https://api.example",
	})
	if err != nil {
		t.Fatal(err)
	}
	app := &App{isPlugin: true, logger: slog.Default(), hubAuth: svc}
	statusPath := APIPrefix + "/hub-auth"
	get := func(handler http.Handler, path string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		return rec
	}
	rec := get(app.Handler(), statusPath)
	if rec.Code != http.StatusUnauthorized || rec.Header().Get(hubauth.ChallengeHeader) != "" {
		t.Fatalf("unauthenticated status request returned %d and headers %v", rec.Code, rec.Header())
	}

	for _, tc := range []struct {
		name      string
		admin     bool
		status    int
		challenge string
	}{
		{"non-admin", false, http.StatusForbidden, ""},
		{"provider admin", true, http.StatusUnauthorized, "required"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			authenticate := func(next http.Handler) http.Handler {
				return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					id := identity.NewPlugin("fixture", "example-admin", "", nil, tc.admin)
					id.Subject = "example-subject"
					id.PreferredUsername = "example-admin"
					next.ServeHTTP(w, r.WithContext(identity.WithIdentity(r.Context(), id)))
				})
			}
			rec := get(app.handler(authenticate, app.requireOSACAdmin, nil), statusPath)
			if rec.Code != tc.status || rec.Header().Get(hubauth.ChallengeHeader) != tc.challenge {
				t.Fatalf("got %d and headers %v", rec.Code, rec.Header())
			}
		})
	}

	if rec := get(app.Handler(), "/oauth/callback"); rec.Code != http.StatusBadRequest {
		t.Fatalf("OAuth callback should reject an absent state without OSAC authentication, got %d", rec.Code)
	}
	app.hubAuth = nil
	if rec := get(app.Handler(), "/oauth/callback"); rec.Code != http.StatusNotFound {
		t.Fatalf("disabled OAuth callback returned %d", rec.Code)
	}
}
