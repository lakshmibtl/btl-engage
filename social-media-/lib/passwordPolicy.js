/**
 * Shared password policy rules matching backend openserver_validate_password_strength().
 */

export const PASSWORD_RULES = [
  { key: 'length', label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { key: 'upper', label: 'One uppercase letter (A-Z)', test: (v) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'One lowercase letter (a-z)', test: (v) => /[a-z]/.test(v) },
  { key: 'number', label: 'One number (0-9)', test: (v) => /[0-9]/.test(v) },
  { key: 'symbol', label: 'One symbol (!@#$%...)', test: (v) => /[^A-Za-z0-9]/.test(v) },
];

export const PASSWORD_POLICY_SUMMARY =
  'Password must be at least 8 characters and include uppercase, lowercase, number, and symbol.';

/** Evaluate each policy rule and return strength score, label, and unmet rules. */
export function evaluatePasswordStrength(password) {
  const value = String(password || '');
  const checks = PASSWORD_RULES.map((rule) => ({
    key: rule.key,
    label: rule.label,
    passed: rule.test(value),
  }));
  const passedCount = checks.filter((c) => c.passed).length;
  const missing = checks.filter((c) => !c.passed).map((c) => c.label);

  let label = 'Weak';
  let color = '#ef4444';
  if (passedCount >= 5) {
    label = 'Strong';
    color = '#10b981';
  } else if (passedCount >= 3) {
    label = 'Medium';
    color = '#f59e0b';
  }

  return {
    valid: passedCount === checks.length,
    score: passedCount,
    total: checks.length,
    label,
    color,
    checks,
    missing,
  };
}

/** Validate a password and return { valid, error } for form submissions. */
export function validatePasswordStrength(password) {
  const value = String(password || '');
  const result = evaluatePasswordStrength(value);
  if (result.valid) {
    return { valid: true, error: null, result };
  }
  return {
    valid: false,
    error: PASSWORD_POLICY_SUMMARY,
    result,
  };
}

