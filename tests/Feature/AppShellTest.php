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
            'step 5' => ['/setup/5'],
            'step 6' => ['/setup/6'],
            'settings' => ['/settings'],
            'not for me' => ['/settings/not-for-me'],
            'help' => ['/help'],
            'search' => ['/search'],
            'show' => ['/show/90001'],
            'shows' => ['/shows'],
            'tonight new' => ['/tonight/new'],
            'tonight rewatch' => ['/tonight/rewatch'],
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
            ->assertSee('<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png">', escape: false)
            ->assertSee('<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png">', escape: false)
            ->assertSee('apple-mobile-web-app-capable', escape: false)
            ->assertSee('apple-mobile-web-app-title', escape: false)
            ->assertSee('apple-mobile-web-app-status-bar-style', escape: false);
    }

    public function test_unknown_setup_steps_are_not_found(): void
    {
        $this->get('/setup/7')->assertNotFound();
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
        // The id Chrome already derives from start_url, so installed apps keep their identity.
        $this->assertSame('/', $manifest['id']);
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

    public function test_favicons_are_real_images(): void
    {
        // favicon.ico was once an empty file; browsers that ask for it got nothing.
        $ico = (string) file_get_contents(public_path('favicon.ico'));
        $this->assertSame("\x00\x00\x01\x00", substr($ico, 0, 4), 'favicon.ico is an ICO file.');
        $this->assertSame(3, unpack('v', substr($ico, 4, 2))[1], 'favicon.ico holds 16, 32 and 48 px.');

        foreach ([16, 32] as $size) {
            $info = getimagesize(public_path("icons/favicon-{$size}.png"));
            $this->assertNotFalse($info);
            $this->assertSame([$size, $size, IMAGETYPE_PNG], [$info[0], $info[1], $info[2]]);
        }
    }
}
