package schema

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// DecodeStrict decode JSON với việc từ chối duplicate key ở mọi mức; khi
// disallowUnknown bật, mọi key không khai báo trong target đều bị lỗi.
func DecodeStrict(data []byte, v any, disallowUnknown bool) error {
	if err := rejectDuplicateKeys(data); err != nil {
		return err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	if disallowUnknown {
		dec.DisallowUnknownFields()
	}
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("invalid JSON: %w", err)
	}
	if _, err := dec.Token(); err != io.EOF {
		return errors.New("invalid JSON: trailing data after document")
	}
	return nil
}

func rejectDuplicateKeys(data []byte) error {
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	tok, err := dec.Token()
	if err != nil {
		return fmt.Errorf("invalid JSON: %w", err)
	}
	return walkJSON(dec, tok)
}

func walkJSON(dec *json.Decoder, tok json.Token) error {
	delim, ok := tok.(json.Delim)
	if !ok {
		return nil
	}
	if delim == '{' {
		return walkObject(dec)
	}
	if delim == '[' {
		return walkArray(dec)
	}
	return nil
}

func walkObject(dec *json.Decoder) error {
	seen := map[string]bool{}
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			return fmt.Errorf("walk JSON key: %w", err)
		}
		key, _ := keyTok.(string)
		if seen[key] {
			return fmt.Errorf("duplicate JSON key %q", key)
		}
		seen[key] = true
		valTok, err := dec.Token()
		if err != nil {
			return fmt.Errorf("walk JSON value: %w", err)
		}
		if err := walkJSON(dec, valTok); err != nil {
			return err
		}
	}
	if _, err := dec.Token(); err != nil {
		return fmt.Errorf("close object: %w", err)
	}
	return nil
}

func walkArray(dec *json.Decoder) error {
	for dec.More() {
		valTok, err := dec.Token()
		if err != nil {
			return fmt.Errorf("walk JSON element: %w", err)
		}
		if err := walkJSON(dec, valTok); err != nil {
			return err
		}
	}
	if _, err := dec.Token(); err != nil {
		return fmt.Errorf("close array: %w", err)
	}
	return nil
}
