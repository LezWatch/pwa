<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Sends a strict Content-Security-Policy on every response. Nothing inline,
 * nothing remote: the app has no remote images, fonts or scripts. Set
 * CSP_REPORT_ONLY=true to report violations without blocking them.
 */
class ContentSecurityPolicy
{
    private const POLICY = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        ."connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; "
        ."base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        // A response that set its own policy keeps it.
        if ($response->headers->has('Content-Security-Policy')
            || $response->headers->has('Content-Security-Policy-Report-Only')) {
            return $response;
        }

        $header = config('app.csp_report_only')
            ? 'Content-Security-Policy-Report-Only'
            : 'Content-Security-Policy';
        $response->headers->set($header, self::POLICY);

        return $response;
    }
}
