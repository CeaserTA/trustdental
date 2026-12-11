<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Middleware\HandleCors;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class PublicWebsiteCors extends HandleCors
{
    public function handle($request, Closure $next)
    {
        if (! $request->is('api/v1/public/*')) {
            return parent::handle($request, $next);
        }

        return $this->publicResponse($request, $next);
    }

    private function publicResponse(Request $request, Closure $next): Response
    {
        $origin = $request->headers->get('Origin');
        if ($origin && $origin !== config('website.origin')) {
            return response()->json(['message' => 'This origin is not allowed.'], 403);
        }
        if (app()->isProduction() && ! $request->isSecure()) {
            return response()->json(['message' => 'HTTPS is required.'], 403);
        }

        $response = $request->isMethod('OPTIONS') ? response()->noContent() : $next($request);
        $response->setVary('Origin', false);
        if ($origin) {
            $response->headers->set('Access-Control-Allow-Origin', $origin);
            $response->headers->set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            $response->headers->set('Access-Control-Allow-Headers', 'Accept, Content-Type');
            $response->headers->set('Access-Control-Expose-Headers', 'Retry-After');
        }
        return $response;
    }
}
