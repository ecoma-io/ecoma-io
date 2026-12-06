module ecoma.io/tools/agent-hooks/projects-map

go 1.27

require ecoma.io/libs/engineering/test-utils-go v0.0.0

// Replace resolve theo go.work dir ở workspace mode (Go 1.27) để graph ops
// (go list -m all, external test package) không đi network. Build thường đi
// qua use-mapping của go.work.
replace ecoma.io/libs/engineering/test-utils-go => ../../../libs/engineering/test-utils-go
