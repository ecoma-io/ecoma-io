// Package engine điều phối pipeline: build các run spec từ routing result,
// chạy formatter trước linter (trong một class) và các class song song, phân
// loại kết quả từng run. Exit-code policy của consumer (hook git chặn,
// lint-hook map 0/2) không nằm ở đây — engine chỉ trả status phân loại.
package engine
