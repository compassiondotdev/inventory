package inv

import (
	"context"
	"fmt"
	"strings"

	"inventory/internal/store"
)

// Photos go straight from the browser to S3 with short-lived upload links:
//
//	1. PrepareUploads hands out keys + upload links (photo and a browser-made thumbnail)
//	2. the browser PUTs the files to S3
//	3. AddPhotos attaches the uploaded keys to the item or location
//
// Files are named after their owner (A-001_20261204-101500-ab12.jpg) so the bucket stays readable.

type UploadSlot struct {
	Key         string `json:"key"`
	Thumb       string `json:"thumb"`
	PutURL      string `json:"putUrl"`
	ThumbPutURL string `json:"thumbPutUrl"`
	ContentType string `json:"contentType"`
}

var imageExt = map[string]string{
	"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
	"image/heic": "heic", "image/heif": "heif",
}

func isLocationCode(code string) bool { return strings.HasPrefix(code, "L-") }

// owner loads the photos of an item or location and returns a function that saves them back.
func (s *Service) owner(ctx context.Context, code string) (*[]Photo, func() error, error) {
	if isLocationCode(code) {
		l, err := s.Location(ctx, code)
		if err != nil {
			return nil, nil, err
		}
		return &l.Photos, func() error { return s.T.Put(ctx, l, store.Cond{}) }, nil
	}
	it, err := s.Item(ctx, code)
	if err != nil {
		return nil, nil, err
	}
	return &it.Photos, func() error { return s.saveItem(ctx, it) }, nil
}

func (s *Service) PrepareUploads(ctx context.Context, owner string, contentTypes []string) ([]UploadSlot, error) {
	if _, _, err := s.owner(ctx, owner); err != nil {
		return nil, err
	}
	if len(contentTypes) == 0 || len(contentTypes) > 30 {
		return nil, bad("Upload between 1 and 30 photos at a time.")
	}
	stamp := s.now().Format("20060102-150405")
	var out []UploadSlot
	for _, ct := range contentTypes {
		ext, ok := imageExt[ct]
		if !ok {
			return nil, bad("Only photos can be uploaded (got %q).", ct)
		}
		base := fmt.Sprintf("%s_%s-%s", owner, stamp, randHex(2))
		slot := UploadSlot{Key: "photos/" + base + "." + ext, Thumb: "thumbs/" + base + ".jpg", ContentType: ct}
		var err error
		if slot.PutURL, err = s.B.PresignPut(ctx, slot.Key, ct); err != nil {
			return nil, err
		}
		if slot.ThumbPutURL, err = s.B.PresignPut(ctx, slot.Thumb, "image/jpeg"); err != nil {
			return nil, err
		}
		out = append(out, slot)
	}
	return out, nil
}

func (s *Service) AddPhotos(ctx context.Context, owner string, ps []Photo, actor string) error {
	photos, save, err := s.owner(ctx, owner)
	if err != nil {
		return err
	}
	n := 0
	for _, p := range ps {
		if !strings.HasPrefix(p.Key, "photos/"+owner+"_") {
			return bad("That upload does not belong to %s.", owner)
		}
		if ok, err := s.B.Exists(ctx, p.Key); err != nil || !ok {
			return bad("The upload of %s did not arrive; try again.", p.Key)
		}
		ph := Photo{Key: p.Key, Caption: strings.TrimSpace(p.Caption), Source: "upload", Added: s.Now(), AddedBy: actor}
		if p.Thumb != "" && strings.HasPrefix(p.Thumb, "thumbs/"+owner+"_") {
			if ok, _ := s.B.Exists(ctx, p.Thumb); ok {
				ph.Thumb = p.Thumb
			}
		}
		*photos = append(*photos, ph)
		n++
	}
	if n == 0 {
		return nil
	}
	if err := save(); err != nil {
		return err
	}
	item, loc := owner, ""
	if isLocationCode(owner) {
		item, loc = "", owner
	}
	return s.log(ctx, "photo", fmt.Sprintf("added %d photo(s)", n), actor, item, loc)
}

// PhotoOp deletes a photo, makes it the cover (first) photo, or changes its caption.
func (s *Service) PhotoOp(ctx context.Context, owner, key, op, caption, actor string) error {
	photos, save, err := s.owner(ctx, owner)
	if err != nil {
		return err
	}
	idx := -1
	for i, p := range *photos {
		if p.Key == key {
			idx = i
		}
	}
	if idx < 0 {
		return ErrNotFound
	}
	p := (*photos)[idx]
	switch op {
	case "delete":
		*photos = append((*photos)[:idx], (*photos)[idx+1:]...)
	case "cover":
		rest := append([]Photo{}, (*photos)[:idx]...)
		rest = append(rest, (*photos)[idx+1:]...)
		*photos = append([]Photo{p}, rest...)
	case "caption":
		(*photos)[idx].Caption = strings.TrimSpace(caption)
	default:
		return bad("Unknown photo action %q.", op)
	}
	if err := save(); err != nil {
		return err
	}
	if op == "delete" {
		s.deleteBlobs(ctx, p)
		item, loc := owner, ""
		if isLocationCode(owner) {
			item, loc = "", owner
		}
		return s.log(ctx, "photo", "deleted a photo", actor, item, loc)
	}
	return nil
}

// deleteBlobs removes a photo's files. The bucket keeps old versions for 90 days, so this can be undone.
func (s *Service) deleteBlobs(ctx context.Context, p Photo) {
	_ = s.B.Delete(ctx, p.Key)
	if p.Thumb != "" {
		_ = s.B.Delete(ctx, p.Thumb)
	}
}

// WithURLs fills in short-lived links so the browser can show the photos.
func (s *Service) WithURLs(ctx context.Context, ps []Photo) []Photo {
	out := make([]Photo, len(ps))
	for i, p := range ps {
		p.URL, _ = s.B.PresignGet(ctx, p.Key, "")
		if p.Thumb != "" {
			p.ThumbURL, _ = s.B.PresignGet(ctx, p.Thumb, "")
		} else {
			p.ThumbURL = p.URL
		}
		out[i] = p
	}
	return out
}
