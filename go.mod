module nknot

go 1.22

// Core hub engine under internal/ has zero OS-specific or Wails dependencies.
require (
	github.com/wailsapp/wails/v2 v2.9.2
	golang.org/x/crypto v0.29.0
	golang.org/x/net v0.31.0
)
