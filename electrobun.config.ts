import type { ElectrobunConfig } from "electrobun";
import packageJson from "./package.json" with { type: "json" };

const isStableBuild = process.argv.some((arg) => arg === "--env=stable" || arg.startsWith("--env=stable"));

export default {
	app: {
		name: "marketing-monitor",
		identifier: "com.bilalbayram.marketingmonitor",
		version: packageJson.version,
	},
	build: {
		bun: {
			entrypoint: "src/bun/index.ts",
		},
		views: {
			mainview: {
				entrypoint: "src/mainview/index.ts",
			},
		},
		copy: {
			"src/mainview/index.html": "views/mainview/index.html",
			"src/mainview/index.css": "views/mainview/index.css",
			"src/mainview/orb.png": "views/mainview/orb.png",
		},
		mac: {
			icons: "icon.iconset",
			codesign: isStableBuild,
			notarize: isStableBuild,
			bundleCEF: false,
		},
		linux: {
			bundleCEF: false,
		},
		win: {
			bundleCEF: false,
		},
	},
	release: {
		baseUrl: "https://github.com/bilalbayram/MarketingMonitor/releases/latest/download",
	},
	scripts: {
		preBuild: "scripts/electrobun-prebuild.ts",
	},
} satisfies ElectrobunConfig;
