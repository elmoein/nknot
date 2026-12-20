module nknot

go 1.22

// Core engine has zero OS-specific dependencies.
// Optional protocol engines can be enabled with build tags when packaging.
require (
	golang.org/x/crypto v0.29.0
	golang.org/x/net v0.31.0
)
