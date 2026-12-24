package nm

import (
	"bytes"
	"encoding/binary"
	"errors"
	"io"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	w := NewWriter(&buf)
	if err := w.Write(map[string]any{"type": "ping", "t": 1}); err != nil {
		t.Fatal(err)
	}
	if err := w.Write(map[string]string{"fa": "خرید سریع"}); err != nil {
		t.Fatal(err)
	}
	a, err := ReadFrame(&buf)
	if err != nil || string(a) != `{"t":1,"type":"ping"}` {
		t.Fatalf("got %q %v", a, err)
	}
	b, err := ReadFrame(&buf)
	if err != nil || string(b) != `{"fa":"خرید سریع"}` {
		t.Fatalf("got %q %v", b, err)
	}
	if _, err := ReadFrame(&buf); !errors.Is(err, io.EOF) {
		t.Fatalf("want EOF, got %v", err)
	}
}

func TestLittleEndianHeader(t *testing.T) {
	f, _ := EncodeRaw([]byte(`{}`))
	if binary.LittleEndian.Uint32(f) != 2 || len(f) != 6 {
		t.Fatalf("bad header %v", f)
	}
}

// Byte-by-byte delivery (a pipe may split frames anywhere).
type slowReader struct{ b []byte }

func (s *slowReader) Read(p []byte) (int, error) {
	if len(s.b) == 0 {
		return 0, io.EOF
	}
	p[0] = s.b[0]
	s.b = s.b[1:]
	return 1, nil
}

func TestPartialReads(t *testing.T) {
	f1, _ := Encode(map[string]int{"a": 1})
	f2, _ := Encode(map[string]int{"b": 2})
	r := &slowReader{b: append(f1, f2...)}
	for _, want := range []string{`{"a":1}`, `{"b":2}`} {
		got, err := ReadFrame(r)
		if err != nil || string(got) != want {
			t.Fatalf("got %q %v", got, err)
		}
	}
}

func TestOversizedRejected(t *testing.T) {
	hdr := make([]byte, 4)
	binary.LittleEndian.PutUint32(hdr, MaxMessageBytes+1)
	if _, err := ReadFrame(bytes.NewReader(hdr)); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("want ErrTooLarge, got %v", err)
	}
	if _, err := EncodeRaw(make([]byte, MaxMessageBytes+1)); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("encode: want ErrTooLarge, got %v", err)
	}
}

func TestTruncatedAndInvalid(t *testing.T) {
	f, _ := EncodeRaw([]byte(`{"a":1}`))
	if _, err := ReadFrame(bytes.NewReader(f[:6])); !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Fatalf("want unexpected EOF, got %v", err)
	}
	bad, _ := EncodeRaw([]byte(`{nope`))
	if _, err := ReadFrame(bytes.NewReader(bad)); err == nil {
		t.Fatal("invalid JSON accepted")
	}
}
