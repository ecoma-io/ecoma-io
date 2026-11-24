module ecoma.io/tools/cli/code-review

go 1.27

require github.com/santhosh-tekuri/jsonschema/v6 v6.0.3

require golang.org/x/text v0.14.0 // indirect

require ecoma.io/libs/engineering/test-utils-go v0.0.0

// Replace resolve theo go.work dir ở workspace mode (Go 1.27) để graph ops
// (go list -m all, external test package) không đi network. Build thường đi
// qua use-mapping của go.work.
replace ecoma.io/libs/engineering/test-utils-go => ../../../libs/engineering/test-utils-go
