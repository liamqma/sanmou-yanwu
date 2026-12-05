from __future__ import annotations

import hashlib
import io
import json
from collections.abc import Callable
from pathlib import Path

import pytest

from data.yanwu_corpus import (
    InvalidYanwuCorpus,
    load_manifest,
    load_normalized_corpus,
    normalized_cache_path,
    raw_cache_path,
    sync_corpus,
)


PINNED_RELEASE = Path(__file__).resolve().parent / "external/yanwu-release.json"
DEFAULT_SKILLS = {
    "孙坚2": "诛凶殄逆",
    "周瑜2": "焰燎江天",
    "诸葛亮2": "星罗棋布",
    "皇甫嵩2": "兵动若神",
    "祝融": "南疆烈刃",
    "张辽": "风袭逍遥",
}
EQUIPPED_SKILLS = {
    "战八方",
    "十面埋伏",
    "折冲御侮",
    "万人之敌",
}


def _hero(name: str, tactics: list[str] | None = None) -> dict:
    return {
        "name": name,
        "tactics": tactics if tactics is not None else ["战八方", "十面埋伏"],
    }


def _report(
    report_id: str,
    season: int,
    *,
    winner: str = "left",
    left: list[dict] | None = None,
    right: list[dict] | None = None,
) -> dict:
    return {
        "id": report_id,
        "createdAt": "2026-08-12T10:42:00Z",
        "updatedAt": "2026-08-17T00:00:00Z",
        "season": f"S{season}",
        "parsed": {
            "winnerSide": winner,
            "leftTeam": {
                "heroes": left
                if left is not None
                else [
                    _hero("SP孙坚"),
                    _hero("SP周瑜", ["折冲御侮", "影・万人之敌"]),
                    _hero("张辽"),
                ]
            },
            "rightTeam": {
                "heroes": right
                if right is not None
                else [
                    _hero("SP诸葛亮"),
                    _hero("皇甫嵩"),
                    _hero("祝融夫人"),
                ]
            },
        },
    }


def _release(season: int, reports: list[dict]) -> dict:
    return {
        "format": "yanwu-report-library-public",
        "version": 1,
        "season": f"S{season}",
        "exportedAt": "2026-08-17T16:10:25.936Z",
        "reports": reports,
    }


def _asset(season: int, release_bytes: bytes) -> dict:
    release = json.loads(release_bytes)
    return {
        "bytes": len(release_bytes),
        "filename": f"S{season}-test.ywrlib.json",
        "report_count": len(release["reports"]),
        "season": season,
        "sha256": hashlib.sha256(release_bytes).hexdigest(),
        "url": (
            "https://github.com/example/yanwu-battle-reports/releases/"
            f"download/test/S{season}-test.ywrlib.json"
        ),
    }


def _manifest(assets: list[dict]) -> dict:
    return {
        "schema_version": 3,
        "repository": "https://github.com/example/yanwu-battle-reports",
        "release_tag": "s7-s16-test",
        "assets": assets,
        "source": {
            "format": "yanwu-report-library-public",
            "version": 1,
        },
        "license": {
            "name": "CC BY 4.0",
            "url": "https://github.com/example/yanwu-battle-reports/blob/main/LICENSE",
        },
    }


def _release_bytes(release: dict) -> bytes:
    return json.dumps(release, ensure_ascii=False).encode()


def _write_manifest(path: Path, manifest: dict) -> None:
    path.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")


def test_sync_populates_reuses_and_authenticates_multi_asset_cache(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    release7 = _release(7, [_report("first", 7)])
    release8 = _release(8, [_report("first", 8), _report("new", 8)])
    source_bytes = {
        7: _release_bytes(release7),
        8: _release_bytes(release8),
    }
    manifest = _manifest(
        [_asset(season, source_bytes[season]) for season in (7, 8)]
    )
    manifest_path = tmp_path / "manifest.json"
    cache_dir = tmp_path / "cache"
    _write_manifest(manifest_path, manifest)
    calls: list[str] = []

    def open_source(request, *, timeout):
        assert timeout == 120
        calls.append(request.full_url)
        season = 7 if "S7-" in request.full_url else 8
        return io.BytesIO(source_bytes[season])

    monkeypatch.setattr("data.yanwu_corpus.urllib.request.urlopen", open_source)
    path, summary, hit = sync_corpus(
        manifest_path,
        cache_dir,
        catalog_version="catalog-v1",
        default_skill=DEFAULT_SKILLS,
        catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
    )
    assert hit is False
    assert len(calls) == 2
    assert summary["accepted_by_season"] == {"7": 1, "8": 1}
    assert path == normalized_cache_path(manifest, cache_dir)
    for asset in manifest["assets"]:
        assert raw_cache_path(asset, cache_dir).exists()

    repeated_path, repeated_summary, repeated_hit = sync_corpus(
        manifest_path,
        cache_dir,
        catalog_version="catalog-v1",
        default_skill=DEFAULT_SKILLS,
        catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
    )
    assert repeated_path == path
    assert repeated_summary == summary
    assert repeated_hit is True
    assert len(calls) == 2

    tampered = json.loads(path.read_text(encoding="utf-8"))
    tampered["reports"][0]["winner"] = "2"
    path.write_text(json.dumps(tampered, ensure_ascii=False), encoding="utf-8")
    repaired_path, _repaired_summary, repaired_hit = sync_corpus(
        manifest_path,
        cache_dir,
        catalog_version="catalog-v1",
        default_skill=DEFAULT_SKILLS,
        catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
    )
    assert repaired_path == path
    assert repaired_hit is False
    assert len(calls) == 2
    validated = load_normalized_corpus(path, manifest, catalog_version="catalog-v1")
    assert validated["reports"][0]["winner"] == "1"


def test_sync_rejects_a_download_that_does_not_match_the_manifest(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    release = _release(7, [_report("valid", 7)])
    source_bytes = _release_bytes(release)
    manifest = _manifest([_asset(7, source_bytes)])
    manifest["assets"][0]["sha256"] = "0" * 64
    manifest_path = tmp_path / "manifest.json"
    cache_dir = tmp_path / "cache"
    _write_manifest(manifest_path, manifest)
    monkeypatch.setattr(
        "data.yanwu_corpus.urllib.request.urlopen",
        lambda _request, *, timeout: io.BytesIO(source_bytes),
    )

    with pytest.raises(InvalidYanwuCorpus, match="failed verification"):
        sync_corpus(
            manifest_path,
            cache_dir,
            catalog_version="catalog-v1",
            default_skill=DEFAULT_SKILLS,
            catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
        )
    assert not normalized_cache_path(manifest, cache_dir).exists()


@pytest.mark.parametrize(
    ("damage", "refusal"),
    [
        pytest.param(
            lambda manifest: manifest["assets"][1].update(season=7),
            "unique ascending seasons",
            id="two assets for one season",
        ),
        pytest.param(
            lambda manifest: manifest["assets"].reverse(),
            "unique ascending seasons",
            id="assets out of season order",
        ),
        pytest.param(
            lambda manifest: manifest["assets"][0].update(
                url="https://example.com/S7-test.ywrlib.json"
            ),
            "must use HTTPS on github.com",
            id="download outside github.com",
        ),
    ],
)
def test_sync_rejects_a_malformed_manifest_before_downloading(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    damage: Callable[[dict], object],
    refusal: str,
):
    manifest = _manifest(
        [
            _asset(7, _release_bytes(_release(7, [_report("first", 7)]))),
            _asset(
                8,
                _release_bytes(
                    _release(8, [_report("first", 8), _report("new", 8)])
                ),
            ),
        ]
    )
    damage(manifest)
    manifest_path = tmp_path / "manifest.json"
    cache_dir = tmp_path / "cache"
    _write_manifest(manifest_path, manifest)
    downloads: list[str] = []

    def open_source(request, *, timeout):
        downloads.append(request.full_url)
        return io.BytesIO()

    monkeypatch.setattr("data.yanwu_corpus.urllib.request.urlopen", open_source)

    with pytest.raises(InvalidYanwuCorpus, match=refusal):
        sync_corpus(
            manifest_path,
            cache_dir,
            catalog_version="catalog-v1",
            default_skill=DEFAULT_SKILLS,
            catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
        )
    assert downloads == []
    assert not cache_dir.exists()


@pytest.mark.parametrize(
    ("later_release", "refusal"),
    [
        pytest.param(
            _release(8, [_report("new", 8)]),
            "S8 asset is not cumulative; missing report 'first'",
            id="an earlier report is gone",
        ),
        pytest.param(
            _release(8, [_report("first", 8, winner="right"), _report("new", 8)]),
            "report 'first' conflicts across season assets",
            id="an earlier report changed",
        ),
        pytest.param(
            _release(8, [_report("first", 7), _report("new", 8)]),
            "report 'first' season does not match its asset",
            id="an earlier report keeps its old season",
        ),
    ],
)
def test_sync_rejects_assets_that_break_the_release_contract(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    later_release: dict,
    refusal: str,
):
    source_bytes = {
        7: _release_bytes(_release(7, [_report("first", 7)])),
        8: _release_bytes(later_release),
    }
    manifest = _manifest(
        [_asset(season, source_bytes[season]) for season in (7, 8)]
    )
    manifest_path = tmp_path / "manifest.json"
    cache_dir = tmp_path / "cache"
    _write_manifest(manifest_path, manifest)
    monkeypatch.setattr(
        "data.yanwu_corpus.urllib.request.urlopen",
        lambda request, *, timeout: io.BytesIO(
            source_bytes[7 if "S7-" in request.full_url else 8]
        ),
    )

    with pytest.raises(InvalidYanwuCorpus, match=refusal):
        sync_corpus(
            manifest_path,
            cache_dir,
            catalog_version="catalog-v1",
            default_skill=DEFAULT_SKILLS,
            catalog_skills=EQUIPPED_SKILLS | set(DEFAULT_SKILLS.values()),
        )
    assert not normalized_cache_path(manifest, cache_dir).exists()


def test_the_pinned_release_passes_the_sync_validation():
    manifest = load_manifest(PINNED_RELEASE)
    seasons = [asset["season"] for asset in manifest["assets"]]
    report_counts = [asset["report_count"] for asset in manifest["assets"]]
    assert seasons == list(range(seasons[0], seasons[0] + len(seasons)))
    assert report_counts == sorted(report_counts)
    assert manifest["license"]["name"] == "CC BY 4.0"
