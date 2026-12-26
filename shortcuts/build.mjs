import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');
const jsDir = path.join(__dirname, 'js');
const cherriSrcPath = path.join(__dirname, 'moire-sync.cherri');
const generatedCherriPath = path.join(distDir, 'moire-sync.generated.cherri');
const unsignedShortcutPath = path.join(distDir, 'Moire-Sync.unsigned.shortcut');
const signedShortcutPath = path.join(distDir, 'Moire-Sync.shortcut');

const cherriBin = process.env.CHERRI_BIN || path.join(os.homedir(), '.local', 'bin', 'cherri');
const plutilBin = '/usr/bin/plutil';
const shortcutsBin = '/usr/bin/shortcuts';
const signMode = process.env.MOIRE_SIGN_MODE || 'people-who-know-me';
const ALLOWED_SIGN_MODES = new Set(['people-who-know-me', 'anyone']);
const shortcutsDbPath = path.join(os.homedir(), 'Library', 'Shortcuts', 'Shortcuts.sqlite');

const DEFAULT_APP_INTENT_DESCRIPTOR = {
	TeamIdentifier: '0000000000',
	BundleIdentifier: 'com.apple.mobilenotes',
	Name: '备忘录',
	AppIntentIdentifier: 'NoteEntity',
	ActionRequiresAppInstallation: true
};

const GENERIC_BLOG_FILTER = {
	Value: {
		WFActionParameterFilterPrefix: 1,
		WFActionParameterFilterTemplates: [
			{
				Operator: 4,
				Values: {
					Unit: 4,
					String: 'Blog'
				},
				Removable: true,
				Property: 'Folder'
			}
		],
		WFContentPredicateBoundedDate: false
	},
	WFSerializationType: 'WFContentPredicateTableTemplate'
};

const NOTE_PROP_SPECS = {
	title: {
		kind: 'text',
		propertyName: 'Name',
		propertyIdentifier: 'title'
	},
	folder: {
		kind: 'text',
		propertyName: 'Folder',
		propertyIdentifier: 'folder'
	},
	creationDate: {
		kind: 'date',
		propertyName: 'Creation Date',
		propertyIdentifier: 'creationDate'
	},
	modificationDate: {
		kind: 'date',
		propertyName: 'Last Modified Date',
		propertyIdentifier: 'modificationDate'
	}
};

const CFG_PATCH_KEYS = ['token', 'owner', 'repo', 'branch', 'proxy', 'bot_name', 'bot_email'];

const DISALLOWED_V27_ACTIONS = new Set([
	'is.workflow.actions.additemtolist',
	'is.workflow.actions.prependitemtolist',
	'is.workflow.actions.insertitemtolist',
	'is.workflow.actions.findvpns',
	'is.workflow.actions.getcurrentvpn'
]);

function readLocalLegacyData() {
	if (process.env.MOIRE_SKIP_LOCAL_CONFIG === '1' || !fs.existsSync(shortcutsDbPath)) {
		return { binding: null, config: null };
	}

	const pyScript = `
import json, plistlib, sqlite3, sys
db_path = sys.argv[1]
con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
cur = con.cursor()

binding = None
cur.execute("SELECT Z_PK, ZMINIMUMCLIENTVERSION FROM ZSHORTCUT WHERE ZNAME = ?", ("Moire: Sync Notes to Github",))
row = cur.fetchone()
if row:
    pk, min_ver = row
    cur.execute("SELECT ZDATA FROM ZSHORTCUTACTIONS WHERE ZSHORTCUT = ?", (pk,))
    arow = cur.fetchone()
    filter_obj = None
    descriptor = None
    if arow and arow[0]:
        actions = plistlib.loads(arow[0])
        for act in actions:
            if act.get("WFWorkflowActionIdentifier") == "is.workflow.actions.filter.notes":
                params = act.get("WFWorkflowActionParameters", {})
                filter_obj = params.get("WFContentItemFilter")
                descriptor = params.get("AppIntentDescriptor")
                break
    binding = {
        "minClientVersion": min_ver,
        "filter": filter_obj,
        "descriptor": descriptor
    }

def extract_literal_text(val):
    if isinstance(val, str):
        return val
    if isinstance(val, dict):
        v = val.get("Value")
        if isinstance(v, dict) and not v.get("attachmentsByRange") and isinstance(v.get("string"), str):
            return v.get("string")
    return None

def extract_literal_dict(val):
    out = {}
    items = val.get("Value", {}).get("WFDictionaryFieldValueItems", []) if isinstance(val, dict) else []
    for item in items:
        k = extract_literal_text(item.get("WFKey"))
        v = extract_literal_text(item.get("WFValue"))
        if k is not None and v is not None:
            out[k] = v
    return out

def input_matches_uuid(params, expected_uuid):
    if not expected_uuid:
        return False
    wf_input = params.get("WFInput")
    if not isinstance(wf_input, dict):
        return False
    val = wf_input.get("Value")
    return isinstance(val, dict) and val.get("OutputUUID") == expected_uuid

config = None
has_legacy_config = False
cur.execute("SELECT Z_PK FROM ZSHORTCUT WHERE ZNAME = ?", ("Moire: Config",))
crow = cur.fetchone()
if crow:
    has_legacy_config = True
    cur.execute("SELECT ZDATA FROM ZSHORTCUTACTIONS WHERE ZSHORTCUT = ?", (crow[0],))
    carow = cur.fetchone()
    if carow and carow[0]:
        actions = plistlib.loads(carow[0])
        cfg = {}
        last_text = None
        last_text_uuid = None
        last_dict = None
        last_dict_uuid = None
        for act in actions:
            ident = act.get("WFWorkflowActionIdentifier")
            params = act.get("WFWorkflowActionParameters", {})
            if ident == "is.workflow.actions.gettext":
                last_text = extract_literal_text(params.get("WFTextActionText"))
                last_text_uuid = params.get("UUID")
                last_dict = None
                last_dict_uuid = None
            elif ident == "is.workflow.actions.dictionary":
                last_dict = extract_literal_dict(params.get("WFItems"))
                last_dict_uuid = params.get("UUID")
                last_text = None
                last_text_uuid = None
            elif ident in ("is.workflow.actions.appendvariable", "is.workflow.actions.setvariable"):
                vname = params.get("WFVariableName")
                if vname in ("token", "owner", "repo", "proxy", "branch") and isinstance(last_text, str) and input_matches_uuid(params, last_text_uuid):
                    stripped = last_text.strip()
                    if stripped:
                        cfg[vname] = stripped
                elif vname == "Bot" and isinstance(last_dict, dict) and input_matches_uuid(params, last_dict_uuid):
                    if last_dict.get("name", "").strip():
                        cfg["bot_name"] = last_dict["name"].strip()
                    if last_dict.get("email", "").strip():
                        cfg["bot_email"] = last_dict["email"].strip()
                last_text = None
                last_text_uuid = None
                last_dict = None
                last_dict_uuid = None
            else:
                last_text = None
                last_text_uuid = None
                last_dict = None
                last_dict_uuid = None
        config = cfg

print(json.dumps({"binding": binding, "hasLegacyConfig": has_legacy_config, "config": config}, ensure_ascii=False))
`;

	let rawOut;
	try {
		rawOut = execFileSync('python3', ['-c', pyScript, shortcutsDbPath], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		});
	} catch (err) {
		throw new Error(
			`Failed to read local Shortcuts data (exit=${err?.status ?? 'unknown'}). No secret values were printed.`
		);
	}
	try {
		return JSON.parse(rawOut);
	} catch {
		throw new Error('Failed to parse local Shortcuts configuration payload.');
	}
}

function makePropAggrandizement(propertyName, propertyIdentifier) {
	return {
		Type: 'WFPropertyVariableAggrandizement',
		PropertyName: propertyName,
		PropertyUserInfo: {
			WFLinkEntityContentPropertyUserInfoPropertyIdentifier: propertyIdentifier
		}
	};
}

function validateAndNormalizeLegacyFilter(filterObj) {
	const templates = filterObj?.Value?.WFActionParameterFilterTemplates;
	if (!Array.isArray(templates) || templates.length !== 1) {
		return null;
	}
	const tpl = templates[0];
	const enumTitle = tpl?.Values?.Enumeration?.Value?.title?.key;
	if (tpl?.Property !== 'Folder' || tpl?.Operator !== 4 || enumTitle !== 'Blog') {
		return null;
	}
	const cloned = structuredClone(filterObj);
	cloned.Value.WFActionParameterFilterTemplates[0].Values.String = enumTitle;
	return cloned;
}

function isValidNoteDescriptor(descriptor) {
	return (
		descriptor &&
		typeof descriptor === 'object' &&
		descriptor.BundleIdentifier === 'com.apple.mobilenotes' &&
		descriptor.AppIntentIdentifier === 'NoteEntity'
	);
}

function validateActions(actions) {
	const groupStack = [];
	const seenUUIDs = new Set();

	const checkTokenRefs = (node, actionIndex) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			for (const item of node) checkTokenRefs(item, actionIndex);
			return;
		}
		if (node.OutputUUID && typeof node.OutputUUID === 'string') {
			if (!seenUUIDs.has(node.OutputUUID)) {
				throw new Error(
					`Action ${actionIndex} references OutputUUID ${node.OutputUUID} before it is defined.`
				);
			}
		}
		for (const val of Object.values(node)) {
			checkTokenRefs(val, actionIndex);
		}
	};

	for (let i = 0; i < actions.length; i++) {
		const action = actions[i];
		const ident = action.WFWorkflowActionIdentifier;
		const params = action.WFWorkflowActionParameters || {};

		if (DISALLOWED_V27_ACTIONS.has(ident)) {
			throw new Error(`Disallowed v27-only action found at index ${i}: ${ident}`);
		}

		if (ident === 'is.workflow.actions.hash' && params.WFHashType !== 'MD5') {
			throw new Error(
				`Hash action at index ${i} must use WFHashType "MD5", got ${JSON.stringify(params.WFHashType)}.`
			);
		}

		if (
			(ident === 'is.workflow.actions.gethtmlfromrichtext' ||
				ident === 'is.workflow.actions.detect.images') &&
			params.WFInput?.WFSerializationType !== 'WFTextTokenAttachment'
		) {
			throw new Error(
				`Action ${ident} at index ${i} must pass WFInput as WFTextTokenAttachment, got ${JSON.stringify(params.WFInput?.WFSerializationType)}.`
			);
		}

		checkTokenRefs(params, i);

		if (params.GroupingIdentifier && typeof params.WFControlFlowMode === 'number') {
			if (params.WFControlFlowMode === 0) {
				groupStack.push({ id: params.GroupingIdentifier, ident, index: i });
			} else if (params.WFControlFlowMode === 1) {
				const top = groupStack[groupStack.length - 1];
				if (!top || top.id !== params.GroupingIdentifier) {
					throw new Error(
						`Control-flow mismatch (else/case) at action ${i} for group ${params.GroupingIdentifier}.`
					);
				}
			} else if (params.WFControlFlowMode === 2) {
				const top = groupStack.pop();
				if (!top || top.id !== params.GroupingIdentifier) {
					throw new Error(
						`Control-flow mismatch (end) at action ${i} for group ${params.GroupingIdentifier}.`
					);
				}
			}
		}

		if (params.UUID && typeof params.UUID === 'string') {
			seenUUIDs.add(params.UUID);
		}
	}

	if (groupStack.length > 0) {
		throw new Error(`Unclosed control-flow groups remaining: ${JSON.stringify(groupStack)}`);
	}
}

function patchWorkflow(workflow, legacyBinding, legacyConfig) {
	const actions = workflow.WFWorkflowActions;
	if (!Array.isArray(actions)) {
		throw new Error('Generated workflow is missing WFWorkflowActions.');
	}

	const appIntentDescriptor = isValidNoteDescriptor(legacyBinding?.descriptor)
		? structuredClone(legacyBinding.descriptor)
		: structuredClone(DEFAULT_APP_INTENT_DESCRIPTOR);
	const normalizedLegacyFilter = validateAndNormalizeLegacyFilter(legacyBinding?.filter);
	const primaryFilter = normalizedLegacyFilter
		? normalizedLegacyFilter
		: structuredClone(GENERIC_BLOG_FILTER);

	let primaryFilterPatched = 0;
	let overrideFilterPatched = 0;
	let makeHtmlPatched = 0;
	let richTextImagesPatched = 0;
	let noteAttachmentsPatched = 0;
	const propsPatched = new Map();
	const cfgPatched = new Map();
	const injectedCfgKeys = [];
	const removeIndices = new Set();

	for (let i = 0; i < actions.length; i++) {
		const action = actions[i];
		if (action.WFWorkflowActionIdentifier !== 'is.workflow.actions.comment') continue;
		const text = action.WFWorkflowActionParameters?.WFCommentActionText;
		if (typeof text !== 'string') continue;

		if (text.startsWith('MOIRE_PATCH_CFG:')) {
			const key = text.slice('MOIRE_PATCH_CFG:'.length);
			if (!CFG_PATCH_KEYS.includes(key)) {
				throw new Error(`Unknown config patch marker: ${text}`);
			}
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.gettext') {
				throw new Error(`Expected gettext after ${text} at index ${i}.`);
			}
			const val = legacyConfig?.[key];
			if (typeof val === 'string' && val.length > 0) {
				target.WFWorkflowActionParameters ||= {};
				target.WFWorkflowActionParameters.WFTextActionText = val;
				injectedCfgKeys.push(key);
			}
			cfgPatched.set(key, (cfgPatched.get(key) || 0) + 1);
			removeIndices.add(i);
		} else if (text === 'MOIRE_PATCH_PRIMARY_FILTER_NOTES') {
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.filter.notes') {
				throw new Error(`Expected filter.notes after ${text} at index ${i}.`);
			}
			const p = (target.WFWorkflowActionParameters ||= {});
			p.AppIntentDescriptor = structuredClone(appIntentDescriptor);
			p.WFContentItemFilter = structuredClone(primaryFilter);
			p.WFContentItemLimitEnabled = false;
			delete p.WFContentItemLimitNumber;
			primaryFilterPatched++;
			removeIndices.add(i);
		} else if (text === 'MOIRE_PATCH_OVERRIDE_FILTER_NOTES') {
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.filter.notes') {
				throw new Error(`Expected filter.notes after ${text} at index ${i}.`);
			}
			const p = (target.WFWorkflowActionParameters ||= {});
			p.AppIntentDescriptor = structuredClone(appIntentDescriptor);
			delete p.WFContentItemFilter;
			p.WFContentItemLimitEnabled = false;
			delete p.WFContentItemLimitNumber;
			overrideFilterPatched++;
			removeIndices.add(i);
		} else if (text === 'MOIRE_PATCH_MAKE_HTML') {
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.gethtmlfromrichtext') {
				throw new Error(`Expected gethtmlfromrichtext after ${text} at index ${i}.`);
			}
			const wfInput = target.WFWorkflowActionParameters?.WFInput;
			const varName =
				wfInput?.WFSerializationType === 'WFTextTokenAttachment'
					? wfInput?.Value?.VariableName
					: wfInput?.WFSerializationType === 'WFTextTokenString' && wfInput?.Value?.string === '\uFFFC'
						? wfInput?.Value?.attachmentsByRange?.['{0, 1}']?.VariableName
						: null;
			if (varName !== 'noteObj') {
				throw new Error(`Expected noteObj WFInput in gethtmlfromrichtext at index ${i + 1}, got ${JSON.stringify(wfInput)}.`);
			}
			target.WFWorkflowActionParameters.WFInput = {
				Value: {
					VariableName: 'noteObj',
					Type: 'Variable'
				},
				WFSerializationType: 'WFTextTokenAttachment'
			};
			makeHtmlPatched++;
			removeIndices.add(i);
		} else if (text === 'MOIRE_PATCH_RICHTEXT_IMAGES') {
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.detect.images') {
				throw new Error(`Expected detect.images after ${text} at index ${i}.`);
			}
			if (target.WFWorkflowActionParameters?.WFInput?.Value?.VariableName !== 'noteObj') {
				throw new Error(`Expected noteObj WFInput in detect.images at index ${i + 1}.`);
			}
			target.WFWorkflowActionParameters.WFInput = {
				Value: {
					VariableName: 'noteObj',
					Type: 'Variable',
					Aggrandizements: [
						{
							Type: 'WFCoercionVariableAggrandizement',
							CoercionItemClass: 'WFRichTextContentItem'
						}
					]
				},
				WFSerializationType: 'WFTextTokenAttachment'
			};
			richTextImagesPatched++;
			removeIndices.add(i);
		} else if (text === 'MOIRE_PATCH_NOTE_ATTACHMENTS') {
			const target = actions[i + 1];
			if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.detect.images') {
				throw new Error(`Expected detect.images after ${text} at index ${i}.`);
			}
			if (target.WFWorkflowActionParameters?.WFInput?.Value?.VariableName !== 'noteObj') {
				throw new Error(`Expected noteObj WFInput in detect.images at index ${i + 1}.`);
			}
			target.WFWorkflowActionParameters.WFInput = {
				Value: {
					VariableName: 'noteObj',
					Type: 'Variable',
					Aggrandizements: [makePropAggrandizement('Attachments', 'attachments')]
				},
				WFSerializationType: 'WFTextTokenAttachment'
			};
			noteAttachmentsPatched++;
			removeIndices.add(i);
		} else if (text.startsWith('MOIRE_PATCH_NOTE_PROP:')) {
			const propId = text.slice('MOIRE_PATCH_NOTE_PROP:'.length);
			const spec = NOTE_PROP_SPECS[propId];
			if (!spec) {
				throw new Error(`Unknown note property patch marker: ${text}`);
			}
			const target = actions[i + 1];
			if (spec.kind === 'text') {
				if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.gettext') {
					throw new Error(`Expected gettext after ${text} at index ${i}.`);
				}
				const tokenRef =
					target.WFWorkflowActionParameters?.WFTextActionText?.Value?.attachmentsByRange?.[
						'{0, 1}'
					];
				if (!tokenRef || tokenRef.VariableName !== 'Repeat Item') {
					throw new Error(`Expected Repeat Item token in gettext for ${propId} at index ${i + 1}.`);
				}
				tokenRef.Aggrandizements = [
					makePropAggrandizement(spec.propertyName, spec.propertyIdentifier)
				];
			} else {
				if (!target || target.WFWorkflowActionIdentifier !== 'is.workflow.actions.format.date') {
					throw new Error(`Expected format.date after ${text} at index ${i}.`);
				}
				const p = target.WFWorkflowActionParameters;
				const tokenRef = p?.WFDate?.Value?.attachmentsByRange?.['{0, 1}'];
				if (!tokenRef || tokenRef.VariableName !== 'Repeat Item') {
					throw new Error(
						`Expected Repeat Item token in format.date for ${propId} at index ${i + 1}.`
					);
				}
				tokenRef.Aggrandizements = [
					makePropAggrandizement(spec.propertyName, spec.propertyIdentifier)
				];
				p.WFDateFormatStyle = 'ISO 8601';
				p.WFISO8601IncludeTime = true;
				delete p.WFTimeFormatStyle;
			}
			propsPatched.set(propId, (propsPatched.get(propId) || 0) + 1);
			removeIndices.add(i);
		} else if (!text.startsWith('Moire: Sync 使用说明')) {
			// Strip Cherri stdlib doc/header comments emitted by --comments.
			removeIndices.add(i);
		}
	}

	if (primaryFilterPatched !== 1) {
		throw new Error(`Expected 1 primary filter.notes patch, got ${primaryFilterPatched}.`);
	}
	if (overrideFilterPatched !== 1) {
		throw new Error(`Expected 1 override filter.notes patch, got ${overrideFilterPatched}.`);
	}
	if (makeHtmlPatched !== 1) {
		throw new Error(`Expected 1 gethtmlfromrichtext patch, got ${makeHtmlPatched}.`);
	}
	if (richTextImagesPatched !== 1) {
		throw new Error(`Expected 1 rich text detect.images patch, got ${richTextImagesPatched}.`);
	}
	if (noteAttachmentsPatched !== 1) {
		throw new Error(`Expected 1 note attachments detect.images patch, got ${noteAttachmentsPatched}.`);
	}
	for (const propId of Object.keys(NOTE_PROP_SPECS)) {
		if (propsPatched.get(propId) !== 1) {
			throw new Error(`Expected 1 patch for note property "${propId}", got ${propsPatched.get(propId) || 0}.`);
		}
	}
	for (const key of CFG_PATCH_KEYS) {
		if (cfgPatched.get(key) !== 1) {
			throw new Error(`Expected 1 config patch marker for "${key}", got ${cfgPatched.get(key) || 0}.`);
		}
	}

	workflow.WFWorkflowActions = actions.filter((_, idx) => !removeIndices.has(idx));

	const rawMinVer = legacyBinding?.minClientVersion;
	const parsedMinVer = rawMinVer ? Number.parseInt(String(rawMinVer), 10) : 900;
	const minVer = Number.isFinite(parsedMinVer) && parsedMinVer > 0 ? parsedMinVer : 900;
	workflow.WFWorkflowMinimumClientVersion = minVer;
	workflow.WFWorkflowMinimumClientVersionString = String(minVer);

	validateActions(workflow.WFWorkflowActions);

	return {
		usedLocalFilter: Boolean(normalizedLegacyFilter),
		injectedToken: injectedCfgKeys.includes('token'),
		injectedCfgKeys
	};
}

function main() {
	if (!ALLOWED_SIGN_MODES.has(signMode)) {
		throw new Error(
			`Invalid MOIRE_SIGN_MODE "${signMode}". Allowed: people-who-know-me, anyone.`
		);
	}
	fs.mkdirSync(distDir, { recursive: true, mode: 0o700 });
	fs.chmodSync(distDir, 0o700);

	const noteToMdSrc = fs.readFileSync(path.join(jsDir, 'note-to-markdown.js'), 'utf8');
	const gitPlannerSrc = fs.readFileSync(path.join(jsDir, 'git-tree-planner.js'), 'utf8');
	const cherriSrc = fs.readFileSync(cherriSrcPath, 'utf8');

	if (!cherriSrc.includes('__NOTE_TO_MD_B64__') || !cherriSrc.includes('__GIT_PLANNER_B64__')) {
		throw new Error('Missing JS injection placeholders in shortcuts/moire-sync.cherri.');
	}

	const noteToMdB64 = Buffer.from(noteToMdSrc, 'utf8').toString('base64');
	const gitPlannerB64 = Buffer.from(gitPlannerSrc, 'utf8').toString('base64');
	const generatedCherri = cherriSrc
		.replaceAll('__NOTE_TO_MD_B64__', noteToMdB64)
		.replaceAll('__GIT_PLANNER_B64__', gitPlannerB64);

	const tmpDir = fs.mkdtempSync(path.join(distDir, 'build-tmp-'));
	fs.chmodSync(tmpDir, 0o700);
	try {
		const tmpGeneratedCherri = path.join(tmpDir, 'moire-sync.generated.cherri');
		const tmpJsonPath = path.join(tmpDir, 'Moire-Sync.unsigned.json');
		const tmpUnsignedPath = path.join(tmpDir, 'Moire-Sync.unsigned.shortcut');
		const tmpSignedPath = path.join(tmpDir, 'Moire-Sync.shortcut');

		fs.writeFileSync(tmpGeneratedCherri, generatedCherri, { encoding: 'utf8', mode: 0o600 });

		execFileSync(
			cherriBin,
			[tmpGeneratedCherri, '--skip-sign', '--comments', '--no-ansi'],
			{ cwd: tmpDir, stdio: 'inherit' }
		);

		const emitted = fs
			.readdirSync(tmpDir)
			.filter((name) => name.endsWith('.shortcut'));
		if (emitted.length !== 1) {
			throw new Error(`Expected 1 compiled .shortcut file in ${tmpDir}, found: ${emitted.join(', ')}`);
		}
		fs.renameSync(path.join(tmpDir, emitted[0]), tmpUnsignedPath);

		execFileSync(plutilBin, ['-convert', 'json', '-o', tmpJsonPath, tmpUnsignedPath], {
			stdio: 'inherit'
		});

		const workflow = JSON.parse(fs.readFileSync(tmpJsonPath, 'utf8'));
		const { binding: legacyBinding, hasLegacyConfig, config: legacyConfig } = readLocalLegacyData();
		if (hasLegacyConfig) {
			const missingKeys = CFG_PATCH_KEYS.filter(
				(k) => typeof legacyConfig?.[k] !== 'string' || legacyConfig[k].length === 0
			);
			if (missingKeys.length > 0) {
				throw new Error(
					`Incomplete local Moire: Config migration; missing keys: ${missingKeys.join(', ')}. Aborting.`
				);
			}
		}
		if (signMode === 'anyone' && (hasLegacyConfig || legacyBinding?.filter)) {
			throw new Error(
				'Refusing to sign with MOIRE_SIGN_MODE=anyone while local config or folder binding is enabled. Set MOIRE_SKIP_LOCAL_CONFIG=1 for public sharing builds.'
			);
		}
		const patchInfo = patchWorkflow(workflow, legacyBinding, legacyConfig);

		fs.chmodSync(tmpJsonPath, 0o600);
		fs.writeFileSync(tmpJsonPath, JSON.stringify(workflow, null, 2), { encoding: 'utf8', mode: 0o600 });
		execFileSync(plutilBin, ['-convert', 'binary1', '-o', tmpUnsignedPath, tmpJsonPath], {
			stdio: 'inherit'
		});
		fs.chmodSync(tmpUnsignedPath, 0o600);

		execFileSync(plutilBin, ['-lint', tmpUnsignedPath], { stdio: 'inherit' });
		execFileSync(
			shortcutsBin,
			['sign', '--mode', signMode, '--input', tmpUnsignedPath, '--output', tmpSignedPath],
			{ stdio: 'inherit' }
		);
		fs.chmodSync(tmpSignedPath, 0o600);

		const header = fs.readFileSync(tmpSignedPath).subarray(0, 4).toString('ascii');
		if (header !== 'AEA1') {
			throw new Error(`Signed shortcut header mismatch: expected AEA1, got ${JSON.stringify(header)}`);
		}

		fs.renameSync(tmpSignedPath, signedShortcutPath);
		fs.chmodSync(signedShortcutPath, 0o600);

		if (patchInfo.injectedCfgKeys.length > 0) {
			// Remove any plaintext intermediate files once a config-bearing signed package is ready.
			fs.rmSync(unsignedShortcutPath, { force: true });
			fs.rmSync(generatedCherriPath, { force: true });
		} else {
			fs.copyFileSync(tmpGeneratedCherri, generatedCherriPath);
			fs.chmodSync(generatedCherriPath, 0o600);
			fs.renameSync(tmpUnsignedPath, unsignedShortcutPath);
			fs.chmodSync(unsignedShortcutPath, 0o600);
		}

		const bindingSummary = patchInfo.usedLocalFilter
			? 'local Blog folder binding copied (read-only)'
			: legacyBinding?.filter
				? 'generic Blog folder filter fallback (legacy filter did not match single Folder=="Blog")'
				: 'generic Blog folder filter fallback (no UUID)';
		const configSummary =
			patchInfo.injectedCfgKeys.length > 0
				? `local Moire: Config migrated (${patchInfo.injectedCfgKeys.join(', ')})`
				: 'no local config injected (placeholders retained)';
		console.log(
			`Built ${path.relative(process.cwd(), signedShortcutPath)} (${workflow.WFWorkflowActions.length} actions, minClientVersion=${workflow.WFWorkflowMinimumClientVersion}, signMode=${signMode}, ${configSummary}, ${bindingSummary}, header=${header}).`
		);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

main();
