<?php

namespace Tests\Feature;

use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AppShellTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    public static function shellUrls(): array
    {
        return [
            'home' => ['/'],
            'step 1' => ['/setup/1'],
            'step 2' => ['/setup/2'],
            'step 3' => ['/setup/3'],
            'step 4' => ['/setup/4'],
            'settings' => ['/settings'],
            'show' => ['/show/90001'],
        ];
    }

    #[DataProvider('shellUrls')]
    public function test_shell_is_served(string $url): void
    {
        $this->get($url)
            ->assertOk()
            ->assertSee('<title>LezWatch.TV</title>', escape: false)
            ->assertSee('id="app"', escape: false)
            ->assertSee('rel="manifest"', escape: false)
            ->assertSee('name="theme-color"', escape: false)
            ->assertSee('rel="apple-touch-icon"', escape: false)
            ->assertSee('<link rel="icon" type="image/svg+xml" href="/icons/lwtv-toaster.svg">', escape: false)
            ->assertSee('apple-mobile-web-app-capable', escape: false)
            ->assertSee('apple-mobile-web-app-title', escape: false)
            ->assertSee('apple-mobile-web-app-status-bar-style', escape: false);
    }

    public function test_unknown_setup_steps_are_not_found(): void
    {
        $this->get('/setup/5')->assertNotFound();
        $this->get('/setup/0')->assertNotFound();
    }

    public function test_malformed_show_ids_are_not_found(): void
    {
        $this->get('/show')->assertNotFound();
        $this->get('/show/0')->assertNotFound();
        $this->get('/show/012')->assertNotFound();
        $this->get('/show/abc')->assertNotFound();
    }

    public function test_manifest_is_valid_and_its_icons_exist(): void
    {
        $manifest = json_decode(file_get_contents(public_path('manifest.webmanifest')), true, flags: JSON_THROW_ON_ERROR);

        $this->assertSame('standalone', $manifest['display']);
        $this->assertSame('/', $manifest['start_url']);
        $this->assertSame('/', $manifest['scope']);

        $icons = collect($manifest['icons']);
        $this->assertNotNull($icons->first(fn ($i) => $i['sizes'] === '192x192' && ($i['purpose'] ?? 'any') === 'any'));
        $this->assertNotNull($icons->first(fn ($i) => $i['sizes'] === '512x512' && ($i['purpose'] ?? 'any') === 'any'));
        $this->assertNotNull($icons->first(fn ($i) => $i['sizes'] === '512x512' && ($i['purpose'] ?? '') === 'maskable'));

        foreach ($icons as $icon) {
            $this->assertFileExists(public_path($icon['src']));
        }
        $this->assertFileExists(public_path('icons/apple-touch-icon.png'));
    }
}
