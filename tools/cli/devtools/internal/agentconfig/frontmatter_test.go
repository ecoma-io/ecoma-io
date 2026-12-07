package agentconfig

import (
	"strings"
	"testing"
)

func TestParseSkillSourceReadsNameAndDescription(t *testing.T) {
	contents := "---\nname: deploy-docs\ndescription: Deploy the docs site.\nlicense: MIT\n---\nBody line.\n"
	source, err := ParseSkillSource(contents, ".agents/skills/deploy-docs/SKILL.md")
	if err != nil {
		t.Fatalf("ParseSkillSource: %v", err)
	}
	if source.Name != "deploy-docs" || source.Description != "Deploy the docs site." {
		t.Fatalf("source = %+v", source)
	}
}

func TestParseSkillSourceRejectsInvalidName(t *testing.T) {
	for name, contents := range map[string]string{
		"uppercase":   "---\nname: DeployDocs\ndescription: d\n---\n",
		"too long":    "---\nname: " + strings.Repeat("a", 65) + "\ndescription: d\n---\n",
		"empty body":  "---\nname: x\ndescription: \"\"\n---\n",
		"no front":    "name: x\n",
		"missing key": "---\nname: x\n---\n",
	} {
		if _, err := ParseSkillSource(contents, "SKILL.md"); err == nil {
			t.Fatalf("%s: expected error", name)
		}
	}
}

func TestParseAgentSourceParsesEveryField(t *testing.T) {
	contents := "---\nname: reviewer\ndescription: Reviews diffs.\ntools: Read, Grep, Bash\nmodel: anthropic/claude-sonnet-5\nmode: subagent\n---\nPrompt body.\n"
	agent, err := ParseAgentSource(contents, ".agents/agents/reviewer.md")
	if err != nil {
		t.Fatalf("ParseAgentSource: %v", err)
	}
	if agent.Name != "reviewer" || agent.Description != "Reviews diffs." {
		t.Fatalf("agent = %+v", agent)
	}
	if strings.Join(agent.Tools, ",") != "Read,Grep,Bash" {
		t.Fatalf("tools = %v", agent.Tools)
	}
	if agent.Model != "anthropic/claude-sonnet-5" || agent.Mode != ModeSubagent {
		t.Fatalf("model/mode = %q/%q", agent.Model, agent.Mode)
	}
	if agent.Body != "Prompt body.\n" {
		t.Fatalf("body = %q", agent.Body)
	}
}

func TestParseAgentSourceAcceptsToolListForm(t *testing.T) {
	contents := "---\nname: x\ndescription: d\ntools:\n  - Read\n  - Write\n---\n"
	agent, err := ParseAgentSource(contents, "x.md")
	if err != nil {
		t.Fatalf("ParseAgentSource: %v", err)
	}
	if len(agent.Tools) != 2 || agent.Tools[0] != "Read" {
		t.Fatalf("tools = %v", agent.Tools)
	}
}

func TestParseAgentSourceRejectsUnknownKeyToolAndMode(t *testing.T) {
	cases := map[string]string{
		"unknown key":  "---\nname: x\ndescription: d\nbogus: 1\n---\n",
		"unknown tool": "---\nname: x\ndescription: d\ntools: Read, NotATool\n---\n",
		"bad mode":     "---\nname: x\ndescription: d\nmode: boss\n---\n",
		"empty tools":  "---\nname: x\ndescription: d\ntools: \"\", \"\"\n---\n",
		"numeric tool": "---\nname: x\ndescription: d\ntools: [1]\n---\n",
		"empty model":  "---\nname: x\ndescription: d\nmodel: \" \"\n---\n",
	}
	for name, contents := range cases {
		if _, err := ParseAgentSource(contents, "x.md"); err == nil {
			t.Fatalf("%s: expected error", name)
		}
	}
}

func TestRenderClaudeAgentNormalizesToolsAndDropsMode(t *testing.T) {
	agent := AgentSource{
		Name:        "reviewer",
		Description: "Reviews diffs.",
		Tools:       []string{"Read", "Grep"},
		Mode:        ModeSubagent,
		Body:        "Prompt.\n",
	}
	got := RenderClaudeAgent(agent)
	want := "---\nname: \"reviewer\"\ndescription: \"Reviews diffs.\"\ntools: \"Read, Grep\"\n---\nPrompt.\n"
	if got != want {
		t.Fatalf("rendered:\n%s\nwant:\n%s", got, want)
	}
}

func TestRenderOpencodeAgentDeniesAllThenAllowsActions(t *testing.T) {
	agent := AgentSource{
		Name:        "reviewer",
		Description: "Reviews diffs.",
		Tools:       []string{"Read", "Grep", "Bash", "BashOutput"},
		Body:        "Prompt.\n",
	}
	rendered, err := RenderOpencodeAgent(agent)
	if err != nil {
		t.Fatalf("RenderOpencodeAgent: %v", err)
	}
	if len(rendered.Warnings) != 0 {
		t.Fatalf("warnings = %v, want none", rendered.Warnings)
	}
	want := "---\ndescription: \"Reviews diffs.\"\nmode: subagent\npermissions:\n  - action: \"*\"\n    resource: \"*\"\n    effect: deny\n  - action: \"read\"\n    resource: \"*\"\n    effect: allow\n  - action: \"grep\"\n    resource: \"*\"\n    effect: allow\n  - action: \"shell\"\n    resource: \"*\"\n    effect: allow\n---\nPrompt.\n"
	if rendered.Contents != want {
		t.Fatalf("rendered:\n%s\nwant:\n%s", rendered.Contents, want)
	}
}

func TestRenderOpencodeAgentDropsAliasModelWithWarning(t *testing.T) {
	agent := AgentSource{Name: "x", Description: "d", Model: "sonnet", Body: "b\n"}
	rendered, err := RenderOpencodeAgent(agent)
	if err != nil {
		t.Fatalf("RenderOpencodeAgent: %v", err)
	}
	if len(rendered.Warnings) != 1 || !strings.Contains(rendered.Warnings[0], "sonnet") {
		t.Fatalf("warnings = %v, want one naming the model", rendered.Warnings)
	}
	if strings.Contains(rendered.Contents, "model:") {
		t.Fatalf("rendered must omit alias model:\n%s", rendered.Contents)
	}

	agent.Model = "anthropic/claude-sonnet-5"
	rendered, err = RenderOpencodeAgent(agent)
	if err != nil {
		t.Fatalf("RenderOpencodeAgent: %v", err)
	}
	if len(rendered.Warnings) != 0 || !strings.Contains(rendered.Contents, "model: \"anthropic/claude-sonnet-5\"") {
		t.Fatalf("provider/model form must be kept: %v, %s", rendered.Warnings, rendered.Contents)
	}
}
