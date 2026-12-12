// Package bashparser là adapter parse shell bằng mvdan.cc/sh/v3 cho git-guard.
//
// Duyệt AST và chỉ chấp nhận cấu trúc an toàn: một danh sách lệnh phẳng (mỗi
// `command` là một chuỗi argv với word/quoting đơn giản); pipeline và chuỗi
// nối tiếp (`&&`, `||`, `;`) được flatten thành các SimpleCommand riêng theo
// thứ tự thực thi, policy phía trên (isolation) lo phần mutation-phải-
// standalone. Redirect chỉ chấp nhận dup thuần (`2>&1`, `1>&2`, `2>&-`,
// `2<&1` — chỉ trỏ fd đã mở, không mở file cũng không inject dữ liệu). Mọi
// construct khác (subshell, command substitution, heredoc, expansion biến,
// file redirect) trả opaque, và policy phía trên sẽ block (fail-closed).
//
// Lit của mvdan giữ text thô (backslash chưa collapse) giống tree-sitter, nên
// các rule fail-closed quanh backslash giữ nguyên. Khác tree-sitter, mvdan
// ghép line-continuation (`co\<newline>mm`) thành MỘT word đúng như bash, nên
// path opaque riêng cho continuation không còn cần thiết.
//
// Khẳng định thiết kế: quoted string là leaf, dấu `&&`, `;`, `|` bên trong
// commit message không bị coi là separator.
package bashparser

import (
	"fmt"
	"strings"

	"mvdan.cc/sh/v3/syntax"

	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
)

// Parse phân tích input và trả về trạng thái ok/opaque/error kèm danh sách
// lệnh phẳng nếu ok.
func Parse(input string) (outcome ir.ParseOutcome) {
	// mvdan nuốt NUL và fold CRLF trong nội bộ: input chứa control char phải
	// fail-closed trước khi AST nhìn thấy, đúng thứ tự của bản TS (parse lỗi
	// syntax vẫn trả error trước).
	defer func() {
		if r := recover(); r != nil {
			// Crash của parser là lỗi hạ tầng: tách khỏi syntax error để main
			// gọi fallback pre-filter thay vì block cứng.
			outcome = ir.ParseOutcome{Status: ir.OutcomeCrash, Reason: fmt.Sprintf("parser crashed: %v", r)}
		}
	}()

	file, err := syntax.NewParser().Parse(strings.NewReader(input), "")
	if err != nil {
		return ir.ParseOutcome{Status: ir.OutcomeError, Reason: "bash syntax error"}
	}

	if ir.ContainsControlChars(input) {
		return ir.ParseOutcome{
			Status: ir.OutcomeOpaque,
			Reason: "input contains control characters (excluding newline/tab)",
		}
	}

	var commands []ir.SimpleCommand
	for _, stmt := range file.Stmts {
		if reason := flattenStmt(stmt, &commands); reason != "" {
			return ir.ParseOutcome{Status: ir.OutcomeOpaque, Reason: reason}
		}
	}

	if len(commands) == 0 {
		return ir.ParseOutcome{Status: ir.OutcomeOpaque, Reason: "no commands parsed"}
	}

	return ir.ParseOutcome{Status: ir.OutcomeOK, Commands: commands}
}

// flattenStmt duyệt một statement top-level và đẩy các SimpleCommand hợp lệ
// vào out; trả về reason rỗng khi hợp lệ. Pipeline và list (`&&`, `||`) được
// bóc element trái-ke, mỗi element đi qua lại đầy đủ các kiểm tra như
// statement thường (mvdan gắn redirect vào element Stmt nên check Redirs phải
// chạy lại ở đây, không nằm trong extractStmt).
func flattenStmt(stmt *syntax.Stmt, out *[]ir.SimpleCommand) string {
	if stmt.Background {
		return "anonymous syntax node: &"
	}
	if stmt.Negated {
		return "unsupported top-level construct: negation"
	}
	if len(stmt.Redirs) > 0 && !allPureDups(stmt.Redirs) {
		return "unsupported top-level construct: redirected_statement"
	}

	if binary, ok := stmt.Cmd.(*syntax.BinaryCmd); ok {
		switch binary.Op {
		case syntax.Pipe, syntax.PipeAll:
			for _, element := range pipeElements(binary) {
				if reason := flattenStmt(element, out); reason != "" {
					return reason
				}
			}
			return ""
		case syntax.AndStmt, syntax.OrStmt:
			for _, element := range listElements(binary) {
				if reason := flattenStmt(element, out); reason != "" {
					return reason
				}
			}
			return ""
		}
	}

	command, extract := extractStmt(stmt)
	if extract != "" {
		return extract
	}
	*out = append(*out, command)
	return ""
}

// pipeElements phẳng hóa chuỗi pipeline trái-ke của mvdan (mỗi toán tử nest
// một cấp) thành danh sách element theo thứ tự thực thi.
func pipeElements(binary *syntax.BinaryCmd) []*syntax.Stmt {
	var elements []*syntax.Stmt
	appendPipeElements(binary, &elements)
	return elements
}

func appendPipeElements(binary *syntax.BinaryCmd, out *[]*syntax.Stmt) {
	if left, ok := binary.X.Cmd.(*syntax.BinaryCmd); ok &&
		(left.Op == syntax.Pipe || left.Op == syntax.PipeAll) {
		appendPipeElements(left, out)
	} else {
		*out = append(*out, binary.X)
	}
	*out = append(*out, binary.Y)
}

// listElements phẳng hóa chuỗi `&&`/`||` trái-ke như pipeline; separator `;`
// không tạo BinaryCmd — mvdan trả các statement riêng ở file.Stmts, và
// `stmt.Semicolon` chỉ ghi dấu `;` tường minh nên không cần chặn.
func listElements(binary *syntax.BinaryCmd) []*syntax.Stmt {
	var elements []*syntax.Stmt
	appendListElements(binary, &elements)
	return elements
}

func appendListElements(binary *syntax.BinaryCmd, out *[]*syntax.Stmt) {
	if left, ok := binary.X.Cmd.(*syntax.BinaryCmd); ok &&
		(left.Op == syntax.AndStmt || left.Op == syntax.OrStmt) {
		appendListElements(left, out)
	} else {
		*out = append(*out, binary.X)
	}
	*out = append(*out, binary.Y)
}

// allPureDups: redirect hợp lệ duy nhất là dup fd (`n>&m`, `n<&m`, `>&m`,
// `n>&-`): chỉ trỏ fd đã mở, không mở file cũng không inject dữ liệu.
func allPureDups(redirs []*syntax.Redirect) bool {
	for _, redirect := range redirs {
		if !isPureDup(redirect) {
			return false
		}
	}
	return true
}

func isPureDup(redirect *syntax.Redirect) bool {
	if redirect.Op != syntax.DplOut && redirect.Op != syntax.DplIn {
		return false
	}
	if redirect.N != nil && !isFdLiteral(redirect.N.Value) {
		return false
	}
	if redirect.Hdoc != nil || redirect.Word == nil || len(redirect.Word.Parts) != 1 {
		return false
	}
	lit, ok := redirect.Word.Parts[0].(*syntax.Lit)
	return ok && isFdLiteral(lit.Value)
}

func isFdLiteral(value string) bool {
	if value == "-" {
		return true
	}
	if value == "" {
		return false
	}
	for _, r := range value {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// extractStmt bóc Cmd của một statement đã qua kiểm tra stmt-level trong
// flattenStmt thành SimpleCommand. Trả về reason rỗng khi hợp lệ.
func extractStmt(stmt *syntax.Stmt) (ir.SimpleCommand, string) {
	switch cmd := stmt.Cmd.(type) {
	case *syntax.TimeClause:
		// `time git push`: bản TS (tree-sitter) thấy `time` là word thường,
		// policy xếp nó vào inert wrapper. Tổng hợp lại argv để policy đánh
		// giá giống hệt; `time -p` giữ flag trong argv vì policy block mọi
		// token lạ giữa wrapper và git. Body phức tạp hơn CallExpr đơn →
		// opaque.
		if cmd.Stmt == nil {
			return ir.SimpleCommand{}, "unsupported top-level construct: time without command"
		}
		call, ok := cmd.Stmt.Cmd.(*syntax.CallExpr)
		if !ok || cmd.Stmt.Semicolon.IsValid() || cmd.Stmt.Background ||
			cmd.Stmt.Negated || len(cmd.Stmt.Redirs) > 0 || len(call.Assigns) > 0 {
			return ir.SimpleCommand{}, "unsupported top-level construct: time around a non-plain command"
		}
		argv := []string{"time"}
		if cmd.PosixFormat {
			argv = append(argv, "-p")
		}
		inner, extract := extractCallExpr(call)
		if extract != "" {
			return ir.SimpleCommand{}, extract
		}
		argv = append(argv, inner.Argv...)
		return ir.SimpleCommand{Argv: argv}, ""
	case *syntax.CallExpr:
		// Gán biến đứng độc lập (không có lệnh): dòng sau có thể dùng $VAR mà
		// không thể theo dõi, nên opaque.
		if len(cmd.Args) == 0 {
			return ir.SimpleCommand{}, "standalone variable assignment (indirection risk)"
		}
		return extractCallExpr(cmd)
	default:
		return ir.SimpleCommand{}, "unsupported top-level construct: " + constructLabel(stmt.Cmd)
	}
}

// constructLabel đặt tên ổn định cho construct không được chấp nhận, dùng
// trong reason của verdict opaque.
func constructLabel(node syntax.Command) string {
	switch cmd := node.(type) {
	case nil:
		return "empty_command"
	case *syntax.BinaryCmd:
		switch cmd.Op {
		case syntax.AndStmt, syntax.OrStmt:
			return "list"
		case syntax.Pipe, syntax.PipeAll:
			return "pipeline"
		default:
			return fmt.Sprintf("%T", cmd.Op)
		}
	case *syntax.Subshell:
		return "subshell"
	case *syntax.Block:
		return "block"
	case *syntax.DeclClause:
		return "declaration"
	case *syntax.FuncDecl:
		return "function_definition"
	case *syntax.IfClause:
		return "if_clause"
	case *syntax.WhileClause:
		// mvdan gộp `until` vào WhileClause.
		return "while_clause"
	case *syntax.ForClause:
		return "for_clause"
	case *syntax.CaseClause:
		return "case_clause"
	case *syntax.ArithmCmd:
		return "arithmetic_command"
	case *syntax.TestClause:
		return "test_command"
	case *syntax.LetClause:
		return "let_command"
	case *syntax.CoprocClause:
		return "coproc"
	case *syntax.TimeClause:
		return "time_command"
	default:
		return fmt.Sprintf("%T", node)
	}
}

// extractCallExpr bóc một CallExpr thành argv + env assignments. Trả về
// reason rỗng khi hợp lệ.
func extractCallExpr(call *syntax.CallExpr) (ir.SimpleCommand, string) {
	var envAssignments []ir.EnvAssignment
	for _, assign := range call.Assigns {
		value, ok := extractAssignValue(assign.Value)
		if !ok {
			return ir.SimpleCommand{}, "variable assignment with complex value"
		}
		envAssignments = append(envAssignments, ir.EnvAssignment{Name: assign.Name.Value, Value: value})
	}

	argv := make([]string, 0, len(call.Args))
	for _, word := range call.Args {
		token, ok, label := extractWord(word)
		if !ok {
			if label == "not_plain_word" {
				return ir.SimpleCommand{}, "argument is not a plain word"
			}
			return ir.SimpleCommand{}, "unsupported construct in command: " + label
		}
		argv = append(argv, token)
	}

	return ir.SimpleCommand{Argv: argv, EnvAssignments: envAssignments}, ""
}

// extractAssignValue chỉ chấp nhận value là một Lit trơn không backslash
// (`FOO=bar`); nil (FOO=), append, array đều từ chối.
func extractAssignValue(value *syntax.Word) (string, bool) {
	if value == nil || len(value.Parts) != 1 {
		return "", false
	}
	lit, ok := value.Parts[0].(*syntax.Lit)
	if !ok || strings.Contains(lit.Value, `\`) {
		return "", false
	}
	return lit.Value, true
}

// extractWord bóc một Word thành token argv sau quoting. Flat Parts là
// concatenation (`ma"in"`). Chấp nhận: Lit trơn không backslash, single quote,
// double quote không expansion. `\"` bên trong double quote giữ nguyên trong
// Lit như tree-sitter: mvdan không collapse escape nên fail-closed.
//
// Trả về (token, ok, label): label rỗng khi ok; "not_plain_word" khi word
// chứa ký tự không tin được; còn lại là tên construct bị từ chối.
func extractWord(word *syntax.Word) (string, bool, string) {
	var result strings.Builder
	for _, part := range word.Parts {
		switch node := part.(type) {
		case *syntax.Lit:
			// Unquoted word chứa backslash: bash collapse escape trước khi
			// exec (`co\mm\it` → `commit`) hoặc coi `\`+newline là
			// continuation; mvdan giữ text thô nên có thể lệch bash.
			// Không tin được → fail-closed.
			if strings.Contains(node.Value, `\`) {
				return "", false, "not_plain_word"
			}
			result.WriteString(node.Value)
		case *syntax.SglQuoted:
			if node.Dollar {
				// $'...' là ANSI-C quoting: bash decode escape (\x2d → '-')
				// trong khi text thô giữ nguyên — chấp nhận raw là false-allow
				// (`$'--no\x2dverify'` trốn khỏi no-verify guard).
				return "", false, "ansi_c_string"
			}
			result.WriteString(node.Value)
		case *syntax.DblQuoted:
			if node.Dollar {
				// $"..." là locale quoting: fail-closed cùng họ với $'...'
				// thay vì bóc quote như tree-sitter từng làm.
				return "", false, "locale_string"
			}
			for _, inner := range node.Parts {
				lit, ok := inner.(*syntax.Lit)
				if !ok {
					// Expansion bên trong double quote ($(cmd), ${var}...).
					return "", false, constructPartLabel(inner)
				}
				if strings.Contains(lit.Value, `\`) {
					return "", false, "not_plain_word"
				}
				result.WriteString(lit.Value)
			}
		default:
			// ParamExp, CmdSubst, ProcSubst, ArithmExp, ExtGlob...
			return "", false, constructPartLabel(part)
		}
	}
	return result.String(), true, ""
}

// constructPartLabel đặt tên ổn định cho word-part construct không được chấp
// nhận, dùng trong reason của verdict opaque.
func constructPartLabel(node syntax.WordPart) string {
	switch node.(type) {
	case *syntax.CmdSubst:
		return "command_substitution"
	case *syntax.ParamExp:
		return "parameter_expansion"
	case *syntax.ProcSubst:
		return "process_substitution"
	case *syntax.ArithmExp:
		return "arithmetic_expansion"
	case *syntax.ExtGlob:
		return "extglob"
	default:
		return fmt.Sprintf("%T", node)
	}
}
