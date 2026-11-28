import { useCallback, useEffect, useMemo, useState } from 'react';
import {
	clearAIConfig,
	loadAIConfig,
	normalizeAIConfig,
	saveAIConfig,
	type AIConfig,
} from './ai-providers';
import { SettingsContext } from './Settings'

export function SettingsProvider({
	children,
}: {
	children: React.ReactNode
}) {
	const [settings, setSettings] = useState<AIConfig>(() => normalizeAIConfig({}));
	const [ready, setReady] = useState(false);

	useEffect(() => {
		let cancelled = false;

		void loadAIConfig().then((config) => {
			if (!cancelled) {
				setSettings(config);
				setReady(true);
			}
		});

		return () => {
			cancelled = true;
		};
	}, []);

	const saveConfig = useCallback(async (config: AIConfig) => {
		const normalized = normalizeAIConfig(config);

		await saveAIConfig(normalized);
		setSettings(normalized);
	}, []);

	const clearConfig = useCallback(() => {
		clearAIConfig();
		setSettings(normalizeAIConfig({}));
	}, []);

	const value = useMemo(
		() => ({ settings, ready, saveConfig, clearConfig }),
		[settings, ready, saveConfig, clearConfig],
	);

	return (
		<SettingsContext.Provider value={value}>
			{children}
		</SettingsContext.Provider>
	);
}
