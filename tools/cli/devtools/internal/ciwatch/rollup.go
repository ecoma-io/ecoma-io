// Package ciwatch theo dõi checks CI của một PR hoặc workflow run và phát
// verdict chốt (terminal) kèm exit-code hợp đồng 0-4 cho agent.
package ciwatch

// CheckNode là một check đã chuẩn hoá từ statusCheckRollup hoặc job của REST.
// Conclusion nil khi check chưa terminal hoặc COMPLETED thiếu kết quả.
type CheckNode struct {
	Name       string
	Status     string
	Conclusion *string
}

// RollupVerdict là kết quả phân loại một snapshot: bucket nào còn active,
// bucket nào đỏ thật, và cặp cờ terminal/failed điều khiển verdict.
type RollupVerdict struct {
	Total     int
	Active    []string
	Failing   []string
	Cancelled []string
	Passed    int
	Rerunning []string
	Ambiguous []string
	Terminal  bool
	Failed    bool
}

var activeStatuses = map[string]bool{
	"QUEUED":      true,
	"IN_PROGRESS": true,
	"WAITING":     true,
	"PENDING":     true,
}

var failingConclusions = map[string]bool{
	"FAILURE":         true,
	"ERROR":           true,
	"TIMED_OUT":       true,
	"ACTION_REQUIRED": true,
	"STARTUP_FAILURE": true,
}

var cancelledConclusions = map[string]bool{
	"CANCELLED": true,
}

func statusContextToCheck(name, state string) CheckNode {
	switch state {
	case "SUCCESS":
		return CheckNode{Name: name, Status: "COMPLETED", Conclusion: new("SUCCESS")}
	case "FAILURE":
		return CheckNode{Name: name, Status: "COMPLETED", Conclusion: new("FAILURE")}
	case "ERROR":
		return CheckNode{Name: name, Status: "COMPLETED", Conclusion: new("ERROR")}
	default:
		return CheckNode{Name: name, Status: "PENDING"}
	}
}

// NormalizeRollupNode chuẩn hoá một node union của statusCheckRollup về
// CheckNode; node thiếu tên usable trả nil để caller bỏ qua.
func NormalizeRollupNode(raw map[string]any) *CheckNode {
	typename, _ := raw["__typename"].(string)
	nameKey := "name"
	if typename == "StatusContext" {
		nameKey = "context"
	}
	name, ok := raw[nameKey].(string)
	if !ok || name == "" {
		return nil
	}
	if typename == "StatusContext" {
		state, ok := raw["state"].(string)
		if !ok {
			state = "PENDING"
		}
		check := statusContextToCheck(name, state)
		return &check
	}
	status, ok := raw["status"].(string)
	if !ok {
		status = "PENDING"
	}
	conclusion, ok := raw["conclusion"].(string)
	if !ok {
		return &CheckNode{Name: name, Status: status}
	}
	return &CheckNode{Name: name, Status: status, Conclusion: &conclusion}
}

// ClassifyRollup phân loại snapshot: terminal khi total > 0, hết active và
// hết ambiguous; active được đánh giá bằng STATUS nên rerun mid-flight với
// conclusion cũ chưa bao giờ là terminal.
func ClassifyRollup(checks []CheckNode) RollupVerdict {
	verdict := RollupVerdict{Total: len(checks)}
	for _, check := range checks {
		if activeStatuses[check.Status] {
			verdict.Active = append(verdict.Active, check.Name)
			if check.Conclusion != nil {
				verdict.Rerunning = append(verdict.Rerunning, check.Name)
			}
			continue
		}
		if check.Conclusion == nil {
			verdict.Ambiguous = append(verdict.Ambiguous, check.Name)
			continue
		}
		if *check.Conclusion == "SUCCESS" {
			verdict.Passed++
		}
		if failingConclusions[*check.Conclusion] {
			verdict.Failing = append(verdict.Failing, check.Name)
		}
		if cancelledConclusions[*check.Conclusion] {
			verdict.Cancelled = append(verdict.Cancelled, check.Name)
		}
	}
	verdict.Terminal = verdict.Total > 0 && len(verdict.Active) == 0 && len(verdict.Ambiguous) == 0
	verdict.Failed = verdict.Terminal && (len(verdict.Failing) > 0 || len(verdict.Cancelled) > 0)
	return verdict
}
