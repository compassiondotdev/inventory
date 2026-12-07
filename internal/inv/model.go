// Package inv holds the inventory rules: items, locations, photos, loans, counts, history, backups.
package inv

// DynamoDB single-table layout (pk / sk):
//
//	ITEM   / A-001                 one record per item, photos embedded
//	LOC    / L-01                  one record per location, photos embedded
//	LOAN   / 20261204T101500-ab12  loans, oldest first
//	AUDIT  / 20261204T101500-ab12  counts of a location, lines embedded
//	EVENT  / 2026-12-04T10:15:00#ab12   history; gsi1pk = EV#<item or location code>, gsi1sk = time
//	META   / counter#A, counter#B, counter#C, counter#S, counter#L, backup
const (
	pkItem  = "ITEM"
	pkLoc   = "LOC"
	pkLoan  = "LOAN"
	pkAudit = "AUDIT"
	pkEvent = "EVENT"
	pkMeta  = "META"
)

type Opt struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

var (
	Tiers = []Opt{
		{"asset", "Asset"},           // one record per physical thing: own code, label, serial
		{"bulk", "Bulk stock"},       // one record per type: cables, clips, stands
		{"consumable", "Consumable"}, // present / not present: screws, ties
		{"set", "Set"},               // separate items that belong together (a speaker pair): counted, moved and lent as one
	}
	Conditions = []string{"New", "Good", "Fair", "Poor", "Broken"}
	Statuses   = []Opt{
		{"ok", "In service"}, {"needs_repair", "Needs repair"}, {"in_repair", "In repair"},
		{"missing", "Missing"}, {"to_discard", "To discard"}, {"retired", "Retired"},
	}
	Categories = []string{
		"Microphones", "Wireless", "Mixers", "Speakers & amps", "DI & stage boxes",
		"Cables", "Power", "Stands & mounts", "Instruments", "Video", "Cases & bags",
		"Hardware & consumables", "Accessories",
	}
	codePrefix = map[string]string{"asset": "A", "bulk": "B", "consumable": "C", "set": "S"}
)

func label(opts []Opt, key string) string {
	for _, o := range opts {
		if o.Key == key {
			return o.Label
		}
	}
	return key
}

func keyFor(opts []Opt, labelOrKey string) string {
	for _, o := range opts {
		if o.Label == labelOrKey || o.Key == labelOrKey {
			return o.Key
		}
	}
	return ""
}

type Photo struct {
	Key      string `dynamodbav:"key" json:"key"`
	Thumb    string `dynamodbav:"thumb,omitempty" json:"thumb,omitempty"`
	Caption  string `dynamodbav:"caption,omitempty" json:"caption,omitempty"`
	Source   string `dynamodbav:"source,omitempty" json:"source,omitempty"`
	Added    string `dynamodbav:"added,omitempty" json:"added,omitempty"`
	AddedBy  string `dynamodbav:"addedBy,omitempty" json:"addedBy,omitempty"`
	URL      string `dynamodbav:"-" json:"url,omitempty"`
	ThumbURL string `dynamodbav:"-" json:"thumbUrl,omitempty"`
}

type Item struct {
	PK            string   `dynamodbav:"pk" json:"-"`
	SK            string   `dynamodbav:"sk" json:"-"`
	Code          string   `dynamodbav:"code" json:"code"`
	Tier          string   `dynamodbav:"tier" json:"tier"`
	Name          string   `dynamodbav:"name" json:"name"`
	Category      string   `dynamodbav:"category,omitempty" json:"category"`
	Brand         string   `dynamodbav:"brand,omitempty" json:"brand"`
	Model         string   `dynamodbav:"model,omitempty" json:"model"`
	Serial        string   `dynamodbav:"serial,omitempty" json:"serial"`
	Location      string   `dynamodbav:"location,omitempty" json:"location"` // location code
	Quantity      *int     `dynamodbav:"quantity,omitempty" json:"quantity"` // nil = unknown
	Condition     string   `dynamodbav:"condition,omitempty" json:"condition"`
	Status        string   `dynamodbav:"status" json:"status"`
	PurchaseDate  string   `dynamodbav:"purchaseDate,omitempty" json:"purchaseDate"`
	PurchasePrice *float64 `dynamodbav:"purchasePrice,omitempty" json:"purchasePrice"`
	EstValue      *float64 `dynamodbav:"estValue,omitempty" json:"estValue"`
	Supplier      string   `dynamodbav:"supplier,omitempty" json:"supplier"`
	Notes         string   `dynamodbav:"notes,omitempty" json:"notes"`
	LegacyID      string   `dynamodbav:"legacyId,omitempty" json:"legacyId"`
	Source        string   `dynamodbav:"source,omitempty" json:"source"`
	LastChecked   string   `dynamodbav:"lastChecked,omitempty" json:"lastChecked"`
	CheckedBy     string   `dynamodbav:"checkedBy,omitempty" json:"checkedBy"`
	CreatedAt     string   `dynamodbav:"createdAt" json:"createdAt"`
	UpdatedAt     string   `dynamodbav:"updatedAt" json:"updatedAt"`
	OnLoan        int      `dynamodbav:"onLoan,omitempty" json:"onLoan"` // quantity currently lent out
	Set           string   `dynamodbav:"set,omitempty" json:"set"`       // code of the set this item belongs to
	Photos        []Photo  `dynamodbav:"photos,omitempty" json:"photos"`
	Rev           string   `dynamodbav:"rev" json:"rev"` // changes on every save; guards against overwriting someone else's edit
}

// ItemInput is what the edit form sends.
type ItemInput struct {
	Tier          string   `json:"tier"`
	Name          string   `json:"name"`
	Category      string   `json:"category"`
	Brand         string   `json:"brand"`
	Model         string   `json:"model"`
	Serial        string   `json:"serial"`
	Location      string   `json:"location"`
	Quantity      *int     `json:"quantity"`
	Condition     string   `json:"condition"`
	Status        string   `json:"status"`
	PurchaseDate  string   `json:"purchaseDate"`
	PurchasePrice *float64 `json:"purchasePrice"`
	EstValue      *float64 `json:"estValue"`
	Supplier      string   `json:"supplier"`
	Notes         string   `json:"notes"`
	// only on create
	CheckedNow bool `json:"checkedNow"`
	// only on edit: the rev the form was opened with
	Rev string `json:"rev"`
}

type LocationInput struct {
	Name        string `json:"name"`
	Parent      string `json:"parent"`
	Kind        string `json:"kind"`
	Description string `json:"description"`
}

// ActionInput covers the quick actions on an item page.
type ActionInput struct {
	Kind      string `json:"kind"` // check | move | status | note | loan | return | delete | join
	Condition string `json:"condition"`
	Quantity  *int   `json:"quantity"`
	Location  string `json:"location"`
	Status    string `json:"status"`
	Note      string `json:"note"`
	Borrower  string `json:"borrower"`
	Purpose   string `json:"purpose"`
	Due       string `json:"due"`
	Qty       int    `json:"qty"`
	LoanID    string `json:"loanId"`
	Confirm   string `json:"confirm"`
	Set       string `json:"set"` // join: the set to join; "" leaves the current set

	via string // set by a set's action on its members, for the history
}

type CountLine struct {
	Result    string `json:"result"` // found | missing | skip
	Qty       *int   `json:"qty"`
	Condition string `json:"condition"`
	Note      string `json:"note"`
}

type CountInput struct {
	Notes string               `json:"notes"`
	Lines map[string]CountLine `json:"lines"` // by item code
}

type Location struct {
	PK          string  `dynamodbav:"pk" json:"-"`
	SK          string  `dynamodbav:"sk" json:"-"`
	Code        string  `dynamodbav:"code" json:"code"`
	Name        string  `dynamodbav:"name" json:"name"`
	Parent      string  `dynamodbav:"parent,omitempty" json:"parent"` // parent location code
	Kind        string  `dynamodbav:"kind" json:"kind"`               // room | container
	Description string  `dynamodbav:"description,omitempty" json:"description"`
	Sort        int     `dynamodbav:"sort" json:"sort"`
	CreatedAt   string  `dynamodbav:"createdAt,omitempty" json:"createdAt"`
	Photos      []Photo `dynamodbav:"photos,omitempty" json:"photos"`
}

type Loan struct {
	PK         string `dynamodbav:"pk" json:"-"`
	SK         string `dynamodbav:"sk" json:"-"`
	ID         string `dynamodbav:"id" json:"id"`
	Item       string `dynamodbav:"item" json:"item"`
	ItemName   string `dynamodbav:"itemName,omitempty" json:"itemName"`
	Qty        int    `dynamodbav:"qty" json:"qty"`
	Borrower   string `dynamodbav:"borrower" json:"borrower"`
	Purpose    string `dynamodbav:"purpose,omitempty" json:"purpose"`
	Out        string `dynamodbav:"out" json:"out"`
	Due        string `dynamodbav:"due,omitempty" json:"due"`
	Returned   string `dynamodbav:"returned,omitempty" json:"returned"`
	Notes      string `dynamodbav:"notes,omitempty" json:"notes"`
	Actor      string `dynamodbav:"actor,omitempty" json:"actor"`
	ReturnedBy string `dynamodbav:"returnedBy,omitempty" json:"returnedBy"`
}

type AuditLine struct {
	Item      string `dynamodbav:"item" json:"item"`
	Name      string `dynamodbav:"name,omitempty" json:"name"`
	Tier      string `dynamodbav:"tier,omitempty" json:"tier"`
	Expected  *int   `dynamodbav:"expected,omitempty" json:"expected"`
	Found     *int   `dynamodbav:"found,omitempty" json:"found"`
	Result    string `dynamodbav:"result" json:"result"` // found | missing | counted | skipped
	Condition string `dynamodbav:"condition,omitempty" json:"condition"`
	Note      string `dynamodbav:"note,omitempty" json:"note"`
}

type Audit struct {
	PK           string      `dynamodbav:"pk" json:"-"`
	SK           string      `dynamodbav:"sk" json:"-"`
	ID           string      `dynamodbav:"id" json:"id"`
	Location     string      `dynamodbav:"location" json:"location"`
	LocationName string      `dynamodbav:"locationName" json:"locationName"`
	At           string      `dynamodbav:"at" json:"at"`
	Actor        string      `dynamodbav:"actor,omitempty" json:"actor"`
	Notes        string      `dynamodbav:"notes,omitempty" json:"notes"`
	Lines        []AuditLine `dynamodbav:"lines" json:"lines"`
}

type Event struct {
	PK       string `dynamodbav:"pk" json:"-"`
	SK       string `dynamodbav:"sk" json:"id"`
	G1PK     string `dynamodbav:"gsi1pk,omitempty" json:"-"`
	G1SK     string `dynamodbav:"gsi1sk,omitempty" json:"-"`
	TS       string `dynamodbav:"ts" json:"ts"`
	Actor    string `dynamodbav:"actor,omitempty" json:"actor"`
	Kind     string `dynamodbav:"kind" json:"kind"`
	Summary  string `dynamodbav:"summary" json:"summary"`
	Item     string `dynamodbav:"item,omitempty" json:"item"`
	Location string `dynamodbav:"location,omitempty" json:"location"`
}

type backupMeta struct {
	PK  string `dynamodbav:"pk"`
	SK  string `dynamodbav:"sk"`
	At  string `dynamodbav:"at"`
	Day string `dynamodbav:"day"`
}
