// Command inventory is the whole backend: inside Lambda it serves the API (function URL) and runs the daily
// backup (EventBridge schedule); on a computer it offers a few admin commands.
//
//	inventory dev [-port 8080]            run API + frontend locally on files in ./.dev (no AWS needed)
//	inventory migrate DUMP.json PHOTODIR  load the first app's data and photos (into AWS, or ./.dev with -dev)
//	inventory seed [-actor NAME]          copy ./.dev (records and photos) into an empty AWS table and bucket
//	inventory backup                      write a backup now
//	inventory restore FILE.xlsx           load edits made in an exported workbook
//
// Settings come from environment variables: TABLE_NAME, BUCKET_NAME, COGNITO_USER_POOL_ID + COGNITO_CLIENT_ID
// (sign-in; without them APP_PASSWORD, default "dev" for `inventory dev`), APP_URL, ALLOWED_ORIGIN,
// APP_TIMEZONE (default Europe/Amsterdam), STALE_DAYS (default 365).
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/aws/aws-lambda-go/events"
	"github.com/aws/aws-lambda-go/lambda"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/dynamodb"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"inventory/internal/api"
	"inventory/internal/inv"
	"inventory/internal/store"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func service(t store.Table, b store.Blobs) *inv.Service {
	zone, err := time.LoadLocation(env("APP_TIMEZONE", "Europe/Amsterdam"))
	if err != nil {
		log.Fatalf("APP_TIMEZONE: %v", err)
	}
	stale, _ := strconv.Atoi(env("STALE_DAYS", "365"))
	return &inv.Service{T: t, B: b, Zone: zone, AppURL: strings.TrimSpace(os.Getenv("APP_URL")), StaleDays: stale}
}

func awsService(ctx context.Context) *inv.Service {
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		log.Fatal(err)
	}
	table, bucket := os.Getenv("TABLE_NAME"), os.Getenv("BUCKET_NAME")
	if table == "" || bucket == "" {
		log.Fatal("set TABLE_NAME and BUCKET_NAME (see the stack outputs)")
	}
	svc := service(&store.Dynamo{C: dynamodb.NewFromConfig(cfg), Name: table}, store.NewS3(s3.NewFromConfig(cfg), bucket))
	svc.Bucket = bucket
	return svc
}

func devService(port int) *inv.Service {
	if err := os.MkdirAll(".dev", 0o755); err != nil {
		log.Fatal(err)
	}
	t, err := store.NewMemTable(filepath.Join(".dev", "table.json"))
	if err != nil {
		log.Fatal(err)
	}
	return service(t, &store.DirBlobs{Dir: filepath.Join(".dev", "bucket"), BaseURL: fmt.Sprintf("http://localhost:%d", port)})
}

func main() {
	if os.Getenv("AWS_LAMBDA_RUNTIME_API") != "" {
		runLambda()
		return
	}
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: inventory dev | migrate DUMP.json PHOTODIR | seed [-actor NAME] | backup | restore FILE.xlsx  (add -dev to use ./.dev)")
		os.Exit(2)
	}
	cmd := os.Args[1]
	fs := flag.NewFlagSet(cmd, flag.ExitOnError)
	dev := fs.Bool("dev", cmd == "dev", "use the local ./.dev store instead of AWS")
	port := fs.Int("port", 8080, "port for `dev`")
	as := fs.String("actor", "", "seed: record every change as made by this person")
	_ = fs.Parse(os.Args[2:])
	ctx := context.Background()
	var svc *inv.Service
	if *dev {
		svc = devService(*port)
	} else {
		svc = awsService(ctx)
	}
	switch cmd {
	case "dev":
		runDev(svc, *port)
	case "migrate":
		if fs.NArg() != 2 {
			log.Fatal("usage: inventory migrate DUMP.json PHOTODIR")
		}
		var lg inv.Legacy
		b, err := os.ReadFile(fs.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		if err := json.Unmarshal(b, &lg); err != nil {
			log.Fatal(err)
		}
		if err := svc.Migrate(ctx, &lg, fs.Arg(1)); err != nil {
			log.Fatal(err)
		}
	case "backup":
		day, err := svc.RunBackup(ctx)
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println("Backup written for", day)
	case "restore":
		if fs.NArg() != 1 {
			log.Fatal("usage: inventory restore FILE.xlsx")
		}
		b, err := os.ReadFile(fs.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		res, err := svc.Restore(ctx, b, "excel-restore")
		if err != nil {
			log.Fatal(err)
		}
		fmt.Printf("Loaded from Excel: %d new, %d updated, new locations %v\n", res.Created, res.Updated, res.NewLocations)
		for _, p := range res.Problems {
			fmt.Println("  skipped", p)
		}
	case "seed":
		if *dev {
			log.Fatal("seed copies ./.dev into AWS; run it without -dev")
		}
		if err := seed(ctx, svc, ".dev", strings.TrimSpace(*as)); err != nil {
			log.Fatal(err)
		}
	default:
		log.Fatalf("unknown command %q", cmd)
	}
}

// runLambda is the single ("fat") function: HTTP requests from the function URL, and the scheduled backup.
func runLambda() {
	ctx := context.Background()
	svc := awsService(ctx)
	srv := api.New(svc, os.Getenv("APP_PASSWORD"), env("ALLOWED_ORIGIN", "*"))
	if pool := os.Getenv("COGNITO_USER_POOL_ID"); pool != "" {
		c, err := api.NewCognito(ctx, os.Getenv("AWS_REGION"), pool, os.Getenv("COGNITO_CLIENT_ID"))
		if err != nil {
			log.Fatalf("cognito: %v", err)
		}
		srv.Cognito = c
	}
	lambda.StartWithOptions(func(ctx context.Context, raw json.RawMessage) (any, error) {
		var probe struct {
			Action         string `json:"action"`
			RequestContext struct {
				HTTP struct {
					Method string `json:"method"`
				} `json:"http"`
			} `json:"requestContext"`
		}
		_ = json.Unmarshal(raw, &probe)
		switch {
		case probe.RequestContext.HTTP.Method != "":
			var ev events.LambdaFunctionURLRequest
			if err := json.Unmarshal(raw, &ev); err != nil {
				return nil, err
			}
			return api.HandleURL(ctx, srv, ev)
		case probe.Action == "backup":
			day, err := svc.RunBackup(ctx)
			if err != nil {
				return nil, err
			}
			log.Printf("daily backup written for %s", day)
			return map[string]string{"backup": day}, nil
		}
		return nil, fmt.Errorf("unknown event: %.200s", raw)
	}, lambda.WithContext(ctx))
}

// runDev serves the API, the built frontend (./web, from `npm run build` in frontend/) and the fake bucket on one port.
// For live reload while working on the frontend, also run `npm run dev` in frontend/ and open http://localhost:5173.
func runDev(svc *inv.Service, port int) {
	if svc.AppURL == "" {
		svc.AppURL = fmt.Sprintf("http://localhost:%d/", port)
	}
	pw := env("APP_PASSWORD", "dev")
	srv := api.New(svc, pw, "*")
	blobs := svc.B.(*store.DirBlobs)
	mux := http.NewServeMux()
	mux.Handle("/api/", srv)
	mux.HandleFunc("/_dev/blob/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, PUT")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		key := strings.TrimPrefix(r.URL.Path, "/_dev/blob/")
		if strings.Contains(key, "..") {
			http.Error(w, "bad key", 400)
			return
		}
		switch r.Method {
		case http.MethodOptions:
		case http.MethodPut:
			b, err := io.ReadAll(r.Body)
			if err == nil {
				err = blobs.Put(r.Context(), key, b, r.Header.Get("Content-Type"))
			}
			if err != nil {
				http.Error(w, err.Error(), 500)
			}
		default:
			if dl := r.URL.Query().Get("dl"); dl != "" {
				w.Header().Set("Content-Disposition", `attachment; filename="`+dl+`"`)
			}
			http.ServeFile(w, r, filepath.Join(blobs.Dir, filepath.FromSlash(key)))
		}
	})
	mux.HandleFunc("/config.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/javascript")
		fmt.Fprintf(w, "window.INVENTORY_API = %q;\n", fmt.Sprintf("http://localhost:%d", port))
	})
	mux.Handle("/", http.FileServer(http.Dir("web")))
	if _, err := os.Stat(filepath.Join("web", "index.html")); err != nil {
		log.Printf("no frontend build in ./web yet: run `npm ci && npm run build` in frontend/")
	}
	log.Printf("dev server on http://localhost:%d  (password %q, data in ./.dev)", port, pw)
	log.Fatal(http.ListenAndServe(fmt.Sprintf(":%d", port), mux))
}
