// Package nm implements Native Messaging framing: a 4-byte length in native byte order
// (little-endian on every platform Chrome/Firefox ship on: Windows x64/arm64, Linux x64, macOS)
// followed by that many bytes of UTF-8 JSON. The same framing is reused on the local pipe
// between the two host instances.
package nm

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// MaxMessageBytes is Chrome's host→browser limit (1 MB). We apply it in both directions.
const MaxMessageBytes = 1024 * 1024

var ErrTooLarge = errors.New("nm: frame too large")

// ReadFrame reads one frame and returns its raw JSON body. io.EOF on a clean end of stream.
func ReadFrame(r io.Reader) ([]byte, error) {
	var hdr [4]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err
	}
	n := binary.LittleEndian.Uint32(hdr[:])
	if n > MaxMessageBytes {
		return nil, ErrTooLarge
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		if errors.Is(err, io.EOF) {
			return nil, io.ErrUnexpectedEOF
		}
		return nil, err
	}
	if !json.Valid(buf) {
		return nil, fmt.Errorf("nm: invalid JSON body")
	}
	return buf, nil
}

// Encode returns the framed bytes of v (JSON-marshalled).
func Encode(v any) ([]byte, error) {
	body, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return EncodeRaw(body)
}

// EncodeRaw frames an already-marshalled JSON body.
func EncodeRaw(body []byte) ([]byte, error) {
	if len(body) > MaxMessageBytes {
		return nil, ErrTooLarge
	}
	out := make([]byte, 4+len(body))
	binary.LittleEndian.PutUint32(out, uint32(len(body)))
	copy(out[4:], body)
	return out, nil
}

// Writer serialises frames from many goroutines onto one stream.
type Writer struct {
	mu sync.Mutex
	w  io.Writer
}

func NewWriter(w io.Writer) *Writer { return &Writer{w: w} }

func (w *Writer) Write(v any) error {
	b, err := Encode(v)
	if err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	_, err = w.w.Write(b)
	return err
}
