import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Descriptions,
  Divider,
  Flex,
  Input,
  InputNumber,
  List,
  QRCode,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Clock, Copy, FileInput, KeyRound, QrCode, RefreshCw, Save, ShieldCheck, Smartphone, UserPlus, Users } from 'lucide-react';
import { control, mcpCall, unwrapMcp } from '../api';
import { ChatAvatar } from '../components/ChatAvatar';
import { useConfirm } from '../components/Confirm';
import { useToast } from '../components/Toast';
import { Empty } from '../components/ui';
import { useApp } from '../state/AppContext';
import type {
  Account,
  LoginPasswordNeeded,
  LoginSuccess,
  PasskeyLoginOptions,
  PhoneLoginCodeSent,
  QrLoginPending,
  TdataImportResult,
} from '../types';

type AddTab = 'qr' | 'phone' | 'tdata' | 'passkey';
type QrStage = 'idle' | 'starting' | 'pending' | 'password' | 'success' | 'error';
type PhoneStage = 'idle' | 'starting' | 'code' | 'password' | 'success' | 'error';
type PasskeyStage = 'idle' | 'starting' | 'waiting' | 'options' | 'password' | 'success' | 'error';

const POLL_INTERVAL_MS = 2000;

export function AccountsPage() {
  const { t } = useTranslation(['accounts', 'common']);
  const { accounts, activeIndex, reloadAccounts, switchAccount } = useApp();
  const toast = useToast();
  const confirm = useConfirm();
  const { message: antdMessage } = AntdApp.useApp();

  const [addTab, setAddTab] = useState<AddTab>('qr');
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState('');
  const [switchingIndex, setSwitchingIndex] = useState<number | null>(null);

  // ---- 账号授权 TTL（get_authorization_ttl / set_authorization_ttl）----
  const [ttlAccountIndex, setTtlAccountIndex] = useState(0);
  const [ttlData, setTtlData] = useState<{ days: number; count: number } | null>(null);
  const [ttlLoading, setTtlLoading] = useState(false);
  const [ttlError, setTtlError] = useState('');
  const [ttlDays, setTtlDays] = useState<number | null>(90);
  const [ttlSaving, setTtlSaving] = useState(false);

  // ---- 当前会话授权设置（change_authorization_settings）----
  const [authSettings, setAuthSettings] = useState({
    calls_disabled: false,
    encrypted_requests_disabled: false,
    confirmed: false,
  });
  const [authSettingsLoaded, setAuthSettingsLoaded] = useState(false);
  const [authSettingsLoading, setAuthSettingsLoading] = useState(false);
  const [authSettingsError, setAuthSettingsError] = useState('');
  const [authSettingsSaving, setAuthSettingsSaving] = useState(false);

  // ---- 扫码登录 ----
  const [qrStage, setQrStage] = useState<QrStage>('idle');
  const [qrPending, setQrPending] = useState<QrLoginPending | null>(null);
  const [qrPassword, setQrPassword] = useState('');
  const [qrPasswordHint, setQrPasswordHint] = useState('');
  const [qrError, setQrError] = useState('');
  const [qrSuccess, setQrSuccess] = useState<LoginSuccess | null>(null);
  const [qrBusy, setQrBusy] = useState(false);
  const qrTimerRef = useRef<number | null>(null);
  const qrGenRef = useRef(0);
  const qrActiveRef = useRef(false);

  // ---- 手机号登录 ----
  const [phone, setPhone] = useState('');
  const [phoneStage, setPhoneStage] = useState<PhoneStage>('idle');
  const [phoneInfo, setPhoneInfo] = useState<PhoneLoginCodeSent | null>(null);
  const [phoneCode, setPhoneCode] = useState('');
  const [phonePassword, setPhonePassword] = useState('');
  const [phoneHint, setPhoneHint] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [phoneSuccess, setPhoneSuccess] = useState<LoginSuccess | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const phoneGenRef = useRef(0);
  const phoneActiveRef = useRef(false);

  // ---- tdata 导入 ----
  const [tdPath, setTdPath] = useState('');
  const [tdPasscode, setTdPasscode] = useState('');
  const [tdIndexes, setTdIndexes] = useState('');
  const [tdVerify, setTdVerify] = useState(true);
  const [tdBusy, setTdBusy] = useState(false);
  const [tdError, setTdError] = useState('');
  const [tdResult, setTdResult] = useState<TdataImportResult | null>(null);

  // ---- Passkey 登录 ----
  const [pkPlatform, setPkPlatform] = useState(false);
  const [pkStage, setPkStage] = useState<PasskeyStage>('idle');
  const [pkOptions, setPkOptions] = useState<PasskeyLoginOptions | null>(null);
  const [pkPassword, setPkPassword] = useState('');
  const [pkHint, setPkHint] = useState('');
  const [pkError, setPkError] = useState('');
  const [pkSuccess, setPkSuccess] = useState<LoginSuccess | null>(null);
  const [pkBusy, setPkBusy] = useState(false);
  const [pkClientData, setPkClientData] = useState('');
  const [pkCredentialId, setPkCredentialId] = useState('');
  const [pkAuthData, setPkAuthData] = useState('');
  const [pkSignature, setPkSignature] = useState('');
  const [pkUserHandle, setPkUserHandle] = useState('');
  const pkTimerRef = useRef<number | null>(null);
  const pkGenRef = useRef(0);
  const pkActiveRef = useRef(false);

  const refreshAccounts = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError('');
    await reloadAccounts();
    setAccountsLoading(false);
  }, [reloadAccounts]);

  // ---------- 扫码登录 ----------
  const stopQrTimer = useCallback(() => {
    if (qrTimerRef.current !== null) {
      window.clearTimeout(qrTimerRef.current);
      qrTimerRef.current = null;
    }
  }, []);

  const applyQrResponse = useCallback(
    (data: any, gen: number) => {
      if (gen !== qrGenRef.current) return;
      const status = data?.status;
      if (status === 'pending') {
        qrActiveRef.current = true;
        setQrStage('pending');
        setQrPending(data as QrLoginPending);
        setQrError('');
        setQrPasswordHint('');
        stopQrTimer();
        const poll = async () => {
          if (gen !== qrGenRef.current) return;
          const res = unwrapMcp<any>(await mcpCall('qr_login_poll', {}, 20));
          if (gen !== qrGenRef.current) return;
          if (!res.ok) {
            qrActiveRef.current = false;
            stopQrTimer();
            setQrStage('error');
            setQrPending(null);
            setQrError(t('qr.failed', { error: res.error || t('common:common.unknownError') }));
            return;
          }
          applyQrResponse(res.data, gen);
        };
        qrTimerRef.current = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
      } else if (status === 'password_needed') {
        qrActiveRef.current = true;
        stopQrTimer();
        setQrStage('password');
        setQrPending(null);
        setQrPasswordHint((data as LoginPasswordNeeded).hint || '');
        setQrError('');
      } else if (status === 'success') {
        qrActiveRef.current = false;
        stopQrTimer();
        setQrStage('success');
        setQrPending(null);
        setQrError('');
        setQrSuccess(data as LoginSuccess);
        void reloadAccounts();
      } else {
        qrActiveRef.current = false;
        stopQrTimer();
        setQrStage('error');
        setQrError(t('qr.failed', { error: String(data?.error || data?.status || t('common:common.unknownError')) }));
      }
    },
    [reloadAccounts, stopQrTimer, t],
  );

  const resetQr = useCallback(() => {
    qrGenRef.current += 1;
    qrActiveRef.current = false;
    stopQrTimer();
    setQrStage('idle');
    setQrPending(null);
    setQrError('');
    setQrPassword('');
    setQrPasswordHint('');
    setQrSuccess(null);
  }, [stopQrTimer]);

  const startQr = async () => {
    stopQrTimer();
    const gen = ++qrGenRef.current;
    setQrStage('starting');
    setQrError('');
    setQrSuccess(null);
    setQrPending(null);
    setQrPassword('');
    setQrPasswordHint('');
    const res = unwrapMcp<any>(await mcpCall('qr_login_start', {}, 25));
    if (gen !== qrGenRef.current) return;
    if (!res.ok) {
      setQrStage('error');
      setQrError(t('qr.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyQrResponse(res.data, gen);
  };

  const submitQrPassword = async () => {
    if (!qrPassword.trim()) {
      setQrError(t('qr.passwordRequired'));
      return;
    }
    const gen = qrGenRef.current;
    setQrBusy(true);
    setQrError('');
    const res = unwrapMcp<any>(await mcpCall('qr_login_submit_password', { password: qrPassword }, 30));
    if (gen !== qrGenRef.current) return;
    setQrBusy(false);
    setQrPassword('');
    if (!res.ok) {
      setQrError(t('qr.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyQrResponse(res.data, gen);
  };

  const cancelQr = async (silent = false) => {
    const active = qrActiveRef.current;
    resetQr();
    if (active) {
      await mcpCall('qr_login_cancel', {}, 15);
      if (!silent) toast.ok(t('qr.cancelled'));
    }
  };

  const copyQrLink = async () => {
    const link = qrPending?.qr_link || '';
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.ok(t('qr.linkCopied'));
    } catch (err) {
      toast.error(t('common:common.unknownError'));
    }
  };

  // ---------- 手机号登录 ----------
  const applyPhoneResponse = useCallback(
    (data: any) => {
      const status = data?.status;
      if (status === 'code_sent') {
        phoneActiveRef.current = true;
        setPhoneStage('code');
        setPhoneInfo(data as PhoneLoginCodeSent);
        setPhoneError('');
      } else if (status === 'password_needed') {
        phoneActiveRef.current = true;
        setPhoneStage('password');
        setPhoneInfo(null);
        setPhoneHint((data as LoginPasswordNeeded).hint || '');
        setPhoneError('');
      } else if (status === 'success') {
        phoneActiveRef.current = false;
        setPhoneStage('success');
        setPhoneInfo(null);
        setPhoneError('');
        setPhoneSuccess(data as LoginSuccess);
        void reloadAccounts();
      } else {
        setPhoneStage('error');
        setPhoneError(t('phone.failed', { error: String(data?.error || data?.status || t('common:common.unknownError')) }));
      }
    },
    [reloadAccounts, t],
  );

  const resetPhone = useCallback(() => {
    phoneGenRef.current += 1;
    phoneActiveRef.current = false;
    setPhoneStage('idle');
    setPhoneInfo(null);
    setPhoneCode('');
    setPhonePassword('');
    setPhoneHint('');
    setPhoneError('');
    setPhoneSuccess(null);
  }, []);

  const startPhone = async () => {
    if (!phone.trim()) {
      setPhoneError(t('phone.phoneRequired'));
      return;
    }
    const gen = ++phoneGenRef.current;
    setPhoneStage('starting');
    setPhoneError('');
    setPhoneSuccess(null);
    setPhoneBusy(true);
    const res = unwrapMcp<any>(await mcpCall('phone_login_start', { phone: phone.trim() }, 25));
    if (gen !== phoneGenRef.current) return;
    setPhoneBusy(false);
    if (!res.ok) {
      setPhoneStage('error');
      setPhoneError(t('phone.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPhoneResponse(res.data);
  };

  const submitPhoneCode = async () => {
    if (!phoneCode.trim()) {
      setPhoneError(t('phone.codeRequired'));
      return;
    }
    const gen = phoneGenRef.current;
    setPhoneBusy(true);
    setPhoneError('');
    const res = unwrapMcp<any>(await mcpCall('phone_login_submit_code', { code: phoneCode.trim() }, 30));
    if (gen !== phoneGenRef.current) return;
    setPhoneBusy(false);
    if (!res.ok) {
      setPhoneError(t('phone.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setPhoneCode('');
    applyPhoneResponse(res.data);
  };

  const resendPhoneCode = async () => {
    const gen = phoneGenRef.current;
    setPhoneBusy(true);
    setPhoneError('');
    const res = unwrapMcp<any>(await mcpCall('phone_login_resend_code', {}, 25));
    if (gen !== phoneGenRef.current) return;
    setPhoneBusy(false);
    if (!res.ok) {
      setPhoneError(t('phone.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPhoneResponse(res.data);
    toast.ok(t('phone.resendOk'));
  };

  const submitPhonePassword = async () => {
    if (!phonePassword.trim()) {
      setPhoneError(t('phone.passwordRequired'));
      return;
    }
    const gen = phoneGenRef.current;
    setPhoneBusy(true);
    setPhoneError('');
    const res = unwrapMcp<any>(await mcpCall('phone_login_submit_password', { password: phonePassword }, 30));
    if (gen !== phoneGenRef.current) return;
    setPhoneBusy(false);
    setPhonePassword('');
    if (!res.ok) {
      setPhoneError(t('phone.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPhoneResponse(res.data);
  };

  const cancelPhone = async (silent = false) => {
    const active = phoneActiveRef.current;
    resetPhone();
    if (active) {
      await mcpCall('phone_login_cancel', {}, 15);
      if (!silent) toast.ok(t('phone.cancelled'));
    }
  };

  // ---------- tdata 导入 ----------
  const submitTdata = async () => {
    if (!tdPath.trim()) {
      setTdError(t('tdata.pathRequired'));
      return;
    }
    const args: Record<string, any> = { path: tdPath.trim(), verify: tdVerify };
    if (tdPasscode) args.passcode = tdPasscode;
    const rawIndexes = tdIndexes.trim();
    if (rawIndexes) {
      const parts = rawIndexes
        .split(/[,，\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const parsed: number[] = [];
      for (const part of parts) {
        if (!/^\d+$/.test(part)) {
          setTdError(t('tdata.indexesInvalid'));
          return;
        }
        parsed.push(Number(part));
      }
      if (parsed.length) args.account_indexes = parsed;
    }
    setTdBusy(true);
    setTdError('');
    setTdResult(null);
    const res = unwrapMcp<TdataImportResult>(await mcpCall('import_tdata_account', args, 110));
    setTdBusy(false);
    if (!res.ok) {
      setTdError(t('tdata.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    setTdResult(res.data || {});
    await reloadAccounts();
  };

  // ---------- Passkey 登录 ----------
  const stopPkTimer = useCallback(() => {
    if (pkTimerRef.current !== null) {
      window.clearTimeout(pkTimerRef.current);
      pkTimerRef.current = null;
    }
  }, []);

  const applyPkResponse = useCallback(
    (data: any, gen: number, platform: boolean) => {
      if (gen !== pkGenRef.current) return;
      const status = data?.status;
      if (status === 'options_ready') {
        if (platform) {
          pkActiveRef.current = true;
          setPkStage('waiting');
          setPkOptions(data as PasskeyLoginOptions);
          setPkError('');
          stopPkTimer();
          const poll = async () => {
            pkTimerRef.current = null;
            if (gen !== pkGenRef.current) return;
            const res = unwrapMcp<any>(await mcpCall('passkey_login_poll', {}, 20));
            if (gen !== pkGenRef.current) return;
            if (!res.ok) {
              pkActiveRef.current = false;
              stopPkTimer();
              setPkStage('error');
              setPkError(t('passkey.failed', { error: res.error || t('common:common.unknownError') }));
              return;
            }
            applyPkResponse(res.data, gen, platform);
          };
          pkTimerRef.current = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
        } else {
          pkActiveRef.current = true;
          stopPkTimer();
          setPkStage('options');
          setPkOptions(data as PasskeyLoginOptions);
          setPkError('');
        }
      } else if (status === 'waiting_for_authenticator') {
        pkActiveRef.current = true;
        setPkStage('waiting');
        setPkOptions((prev) => prev || (data as PasskeyLoginOptions));
        setPkError('');
        if (pkTimerRef.current === null) {
          const poll = async () => {
            pkTimerRef.current = null;
            if (gen !== pkGenRef.current) return;
            const res = unwrapMcp<any>(await mcpCall('passkey_login_poll', {}, 20));
            if (gen !== pkGenRef.current) return;
            if (!res.ok) {
              pkActiveRef.current = false;
              stopPkTimer();
              setPkStage('error');
              setPkError(t('passkey.failed', { error: res.error || t('common:common.unknownError') }));
              return;
            }
            applyPkResponse(res.data, gen, platform);
          };
          pkTimerRef.current = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
        }
      } else if (status === 'password_needed') {
        pkActiveRef.current = true;
        stopPkTimer();
        setPkStage('password');
        setPkHint((data as LoginPasswordNeeded).hint || '');
        setPkError('');
      } else if (status === 'success') {
        pkActiveRef.current = false;
        stopPkTimer();
        setPkStage('success');
        setPkOptions(null);
        setPkError('');
        setPkSuccess(data as LoginSuccess);
        void reloadAccounts();
      } else {
        pkActiveRef.current = false;
        stopPkTimer();
        setPkStage('error');
        setPkError(t('passkey.failed', { error: String(data?.error || data?.status || t('common:common.unknownError')) }));
      }
    },
    [reloadAccounts, stopPkTimer, t],
  );

  const resetPk = useCallback(() => {
    pkGenRef.current += 1;
    pkActiveRef.current = false;
    stopPkTimer();
    setPkStage('idle');
    setPkOptions(null);
    setPkPassword('');
    setPkHint('');
    setPkError('');
    setPkSuccess(null);
    setPkClientData('');
    setPkCredentialId('');
    setPkAuthData('');
    setPkSignature('');
    setPkUserHandle('');
  }, [stopPkTimer]);

  const startPasskey = async () => {
    stopPkTimer();
    const gen = ++pkGenRef.current;
    const platform = pkPlatform;
    setPkStage('starting');
    setPkError('');
    setPkSuccess(null);
    setPkOptions(null);
    setPkPassword('');
    setPkHint('');
    const res = unwrapMcp<any>(await mcpCall('passkey_login_start', { platform }, 25));
    if (gen !== pkGenRef.current) return;
    if (!res.ok) {
      setPkStage('error');
      setPkError(t('passkey.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPkResponse(res.data, gen, platform);
  };

  const submitPkAssertion = async () => {
    if (
      !pkClientData.trim() ||
      !pkCredentialId.trim() ||
      !pkAuthData.trim() ||
      !pkSignature.trim() ||
      !pkUserHandle.trim()
    ) {
      setPkError(t('passkey.fieldsRequired'));
      return;
    }
    const gen = pkGenRef.current;
    setPkBusy(true);
    setPkError('');
    const res = unwrapMcp<any>(
      await mcpCall(
        'passkey_login_submit_assertion',
        {
          client_data_json: pkClientData.trim(),
          credential_id: pkCredentialId.trim(),
          authenticator_data: pkAuthData.trim(),
          signature: pkSignature.trim(),
          user_handle: pkUserHandle.trim(),
        },
        30,
      ),
    );
    if (gen !== pkGenRef.current) return;
    setPkBusy(false);
    if (!res.ok) {
      setPkError(t('passkey.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPkResponse(res.data, gen, pkPlatform);
  };

  const submitPkPassword = async () => {
    if (!pkPassword.trim()) {
      setPkError(t('passkey.passwordRequired'));
      return;
    }
    const gen = pkGenRef.current;
    setPkBusy(true);
    setPkError('');
    const res = unwrapMcp<any>(await mcpCall('passkey_login_submit_password', { password: pkPassword }, 30));
    if (gen !== pkGenRef.current) return;
    setPkBusy(false);
    setPkPassword('');
    if (!res.ok) {
      setPkError(t('passkey.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    applyPkResponse(res.data, gen, pkPlatform);
  };

  const cancelPasskey = async (silent = false) => {
    const active = pkActiveRef.current;
    resetPk();
    if (active) {
      await mcpCall('passkey_login_cancel', {}, 15);
      if (!silent) toast.ok(t('passkey.cancelled'));
    }
  };

  // 离开页面时取消仍在等待的登录流程，避免留下临时账号槽位
  useEffect(
    () => () => {
      qrGenRef.current += 1;
      if (qrTimerRef.current !== null) window.clearTimeout(qrTimerRef.current);
      if (qrActiveRef.current) void mcpCall('qr_login_cancel', {}, 10);
      phoneGenRef.current += 1;
      if (phoneActiveRef.current) void mcpCall('phone_login_cancel', {}, 10);
      pkGenRef.current += 1;
      if (pkTimerRef.current !== null) window.clearTimeout(pkTimerRef.current);
      if (pkActiveRef.current) void mcpCall('passkey_login_cancel', {}, 10);
    },
    [],
  );

  const onSwitch = async (account: Account) => {
    if (account.active || !account.logged_in) return;
    setSwitchingIndex(account.index);
    try {
      await switchAccount(account.index);
      setAccountsError('');
    } finally {
      setSwitchingIndex(null);
    }
  };

  const onAddTabChange = (next: string) => {
    const key = next as AddTab;
    if (key === addTab) return;
    if (addTab === 'qr' && qrActiveRef.current) void cancelQr(true);
    if (addTab === 'phone' && phoneActiveRef.current) void cancelPhone(true);
    if (addTab === 'passkey' && pkActiveRef.current) void cancelPasskey(true);
    setAddTab(key);
  };

  useEffect(() => {
    if (activeIndex !== null) setTtlAccountIndex(activeIndex);
  }, [activeIndex]);

  const loadTtl = useCallback(
    async (idx: number) => {
      setTtlLoading(true);
      setTtlError('');
      const res = await control<{ authorization_ttl_days?: number; count?: number }>(
        'get_authorization_ttl',
        { account_index: idx },
        20,
      );
      setTtlLoading(false);
      if (!res.ok) {
        setTtlData(null);
        setTtlError(t('ttl.loadFailed', { error: res.error || t('common:common.unknownError') }));
        return;
      }
      setTtlData({
        days: Number(res.result?.authorization_ttl_days ?? 0),
        count: Number(res.result?.count ?? 0),
      });
    },
    [t],
  );

  useEffect(() => {
    void loadTtl(ttlAccountIndex);
  }, [loadTtl, ttlAccountIndex]);

  const submitTtl = async () => {
    if (ttlDays === null || !Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 365) {
      toast.warn(t('ttl.invalid'));
      return;
    }
    const ok = await confirm({
      title: t('ttl.confirmTitle'),
      message: t('ttl.confirmMessage', { days: ttlDays, index: ttlAccountIndex }),
      confirmText: t('ttl.save'),
      danger: true,
    });
    if (!ok) return;
    setTtlSaving(true);
    const res = await control<{ authorization_ttl_days?: number }>(
      'set_authorization_ttl',
      { account_index: ttlAccountIndex, days: ttlDays },
      20,
    );
    setTtlSaving(false);
    if (!res.ok) {
      toast.error(t('ttl.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    const saved = Number(res.result?.authorization_ttl_days ?? ttlDays);
    toast.ok(t('ttl.saved', { days: saved }));
    void loadTtl(ttlAccountIndex);
  };

  const loadAuthSettings = useCallback(
    async (idx: number) => {
      setAuthSettingsLoading(true);
      setAuthSettingsError('');
      const res = await control<{ sessions?: any[] }>('get_active_sessions', { account_index: idx }, 20);
      setAuthSettingsLoading(false);
      if (!res.ok) {
        setAuthSettingsLoaded(false);
        setAuthSettingsError(
          t('authSettings.loadFailed', { error: res.error || t('common:common.unknownError') }),
        );
        return;
      }
      const sessions = res.result?.sessions || [];
      const current =
        sessions.find((item) => String(item.hash) === '0') || sessions.find((item) => item.current);
      setAuthSettings({
        calls_disabled: Boolean(current?.calls_disabled),
        encrypted_requests_disabled: Boolean(current?.encrypted_requests_disabled),
        confirmed: false,
      });
      setAuthSettingsLoaded(true);
    },
    [t],
  );

  useEffect(() => {
    void loadAuthSettings(ttlAccountIndex);
  }, [loadAuthSettings, ttlAccountIndex]);

  const saveAuthSettings = async () => {
    const ok = await confirm({
      title: t('authSettings.confirmTitle'),
      message: t('authSettings.confirmMessage', { index: ttlAccountIndex }),
      confirmText: t('authSettings.save'),
      danger: true,
    });
    if (!ok) return;
    setAuthSettingsSaving(true);
    const args: Record<string, any> = {
      account_index: ttlAccountIndex,
      hash: 0,
      calls_disabled: authSettings.calls_disabled,
      encrypted_requests_disabled: authSettings.encrypted_requests_disabled,
    };
    if (authSettings.confirmed) args.confirmed = true;
    const res = await control<any>('change_authorization_settings', args, 20);
    setAuthSettingsSaving(false);
    if (!res.ok) {
      antdMessage.error(t('authSettings.failed', { error: res.error || t('common:common.unknownError') }));
      return;
    }
    antdMessage.success(t('authSettings.saved'));
    setAuthSettings((prev) => ({
      calls_disabled:
        typeof res.result?.calls_disabled === 'boolean' ? res.result.calls_disabled : prev.calls_disabled,
      encrypted_requests_disabled:
        typeof res.result?.encrypted_requests_disabled === 'boolean'
          ? res.result.encrypted_requests_disabled
          : prev.encrypted_requests_disabled,
      confirmed: false,
    }));
  };

  const accountOptions = accounts.map((account) => ({
    value: account.index,
    label: `#${account.index} ${account.name || account.user_id || ''}`.trim(),
  }));

  const accountColumns: ColumnsType<Account> = [
    {
      title: t('columns.index'),
      dataIndex: 'index',
      width: 70,
      render: (value: number) => <span className="mono">#{value}</span>,
    },
    {
      title: t('columns.account'),
      key: 'account',
      render: (_, account) => (
        <Flex align="center" gap={8}>
          <ChatAvatar chatId={account.user_id || ''} title={account.name} accountIndex={account.index} size={28} />
          <span>{account.name || t('common:common.notLoggedIn')}</span>
        </Flex>
      ),
    },
    {
      title: t('columns.userId'),
      dataIndex: 'user_id',
      render: (value?: string) => <span className="mono">{value || '—'}</span>,
    },
    {
      title: t('columns.username'),
      dataIndex: 'username',
      render: (value?: string) => (value ? <span>@{value}</span> : '—'),
    },
    {
      title: t('columns.status'),
      key: 'status',
      render: (_, account) => (
        <Flex gap={6} wrap>
          {account.active && <Tag color="blue">{t('currentTag')}</Tag>}
          {account.logged_in ? <Tag color="green">{t('loggedIn')}</Tag> : <Tag>{t('notLoggedIn')}</Tag>}
        </Flex>
      ),
    },
    {
      title: t('columns.actions'),
      key: 'actions',
      width: 110,
      render: (_, account) =>
        account.active ? (
          <Typography.Text type="secondary">—</Typography.Text>
        ) : (
          <Button
            size="small"
            disabled={!account.logged_in}
            loading={switchingIndex === account.index}
            onClick={() => void onSwitch(account)}
          >
            {t('switch')}
          </Button>
        ),
    },
  ];

  const renderSuccess = (success: LoginSuccess | null, onAgain: () => void, tKey: 'qr' | 'phone' | 'passkey') => {
    if (!success) return null;
    const name = success.user?.name || success.user_name || success.user_id || '';
    const id = success.user_id || success.user?.user_id || '';
    return (
      <Flex vertical gap={12}>
        <Alert
          type="success"
          showIcon
          message={t(`${tKey}.successTitle`)}
          description={
            <Flex vertical gap={4}>
              <span>{t('qr.successUser', { name: name || '—', id: id || '—' })}</span>
              {success.duplicate && <span>{t('qr.duplicate')}</span>}
            </Flex>
          }
        />
        <Flex>
          <Button onClick={onAgain}>{t('again')}</Button>
        </Flex>
      </Flex>
    );
  };

  const renderPasswordBlock = (opts: {
    hint: string;
    value: string;
    onChange: (value: string) => void;
    onSubmit: () => void;
    onCancel: () => void;
    busy: boolean;
    tKey: 'qr' | 'phone' | 'passkey';
  }) => (
    <Flex vertical gap={12}>
      <Alert
        type="warning"
        showIcon
        message={t(`${opts.tKey}.passwordTitle`)}
        description={
          <Flex vertical gap={4}>
            {opts.tKey === 'qr' && <span>{t('qr.passwordHint')}</span>}
            {opts.hint && <span>{t('qr.passwordHintOptional', { hint: opts.hint })}</span>}
          </Flex>
        }
      />
      <Input.Password
        value={opts.value}
        onChange={(event) => opts.onChange(event.target.value)}
        onPressEnter={opts.onSubmit}
        placeholder={t(`${opts.tKey}.passwordPlaceholder`)}
        autoComplete="off"
      />
      <Space wrap>
        <Button type="primary" loading={opts.busy} onClick={opts.onSubmit}>
          {t(`${opts.tKey}.submitPassword`)}
        </Button>
        <Button onClick={opts.onCancel}>{t(`${opts.tKey}.cancel`)}</Button>
      </Space>
    </Flex>
  );

  const renderQrTab = () => (
    <Flex vertical gap={14}>
      <Typography.Text type="secondary">{t('qr.desc')}</Typography.Text>
      {qrError && <Alert type="error" showIcon message={qrError} />}
      {qrStage === 'success' && renderSuccess(qrSuccess, resetQr, 'qr')}
      {qrStage === 'password' &&
        renderPasswordBlock({
          hint: qrPasswordHint,
          value: qrPassword,
          onChange: setQrPassword,
          onSubmit: () => void submitQrPassword(),
          onCancel: () => void cancelQr(),
          busy: qrBusy,
          tKey: 'qr',
        })}
      {(qrStage === 'idle' || qrStage === 'error') && (
        <Flex>
          <Button type="primary" icon={<QrCode size={15} />} onClick={() => void startQr()}>
            {t('qr.start')}
          </Button>
        </Flex>
      )}
      {qrStage === 'starting' && (
        <Flex align="center" gap={8}>
          <Spin size="small" />
          <Typography.Text type="secondary">{t('qr.starting')}</Typography.Text>
        </Flex>
      )}
      {qrStage === 'pending' && qrPending && (
        <Flex vertical align="center" gap={12}>
          <div style={{ background: '#fff', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
            <QRCode
              type="svg"
              value={qrPending.qr_link || ''}
              size={220}
              bordered={false}
              errorLevel="M"
              color="#000000"
              bgColor="#ffffff"
            />
          </div>
          <Typography.Text>{t('qr.scanHint')}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {qrPending.expires_in
              ? t('qr.expiresIn', { s: qrPending.expires_in })
              : t('qr.expiresUnknown')}
          </Typography.Text>
          <Flex align="center" gap={8}>
            <Spin size="small" />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t('qr.polling')}
            </Typography.Text>
          </Flex>
          <Space wrap>
            <Button icon={<Copy size={14} />} onClick={() => void copyQrLink()}>
              {t('qr.copyLink')}
            </Button>
            <Button danger onClick={() => void cancelQr()}>
              {t('qr.cancel')}
            </Button>
          </Space>
        </Flex>
      )}
    </Flex>
  );

  const renderPhoneTab = () => (
    <Flex vertical gap={14}>
      <Typography.Text type="secondary">{t('phone.desc')}</Typography.Text>
      {phoneError && <Alert type="error" showIcon message={phoneError} />}
      {phoneStage === 'success' && renderSuccess(phoneSuccess, resetPhone, 'phone')}
      {phoneStage === 'password' &&
        renderPasswordBlock({
          hint: phoneHint,
          value: phonePassword,
          onChange: setPhonePassword,
          onSubmit: () => void submitPhonePassword(),
          onCancel: () => void cancelPhone(),
          busy: phoneBusy,
          tKey: 'phone',
        })}
      {(phoneStage === 'idle' || phoneStage === 'error' || phoneStage === 'starting') && (
        <Flex vertical gap={10} style={{ maxWidth: 420 }}>
          <div>
            <Typography.Text>{t('phone.phoneLabel')}</Typography.Text>
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              onPressEnter={() => void startPhone()}
              placeholder={t('phone.phonePlaceholder')}
              style={{ marginTop: 6 }}
              disabled={phoneStage === 'starting'}
            />
          </div>
          <Flex>
            <Button
              type="primary"
              icon={<Smartphone size={15} />}
              loading={phoneStage === 'starting'}
              onClick={() => void startPhone()}
            >
              {phoneStage === 'starting' ? t('phone.starting') : t('phone.start')}
            </Button>
          </Flex>
        </Flex>
      )}
      {phoneStage === 'code' && phoneInfo && (
        <Flex vertical gap={12} style={{ maxWidth: 460 }}>
          <Alert
            type="info"
            showIcon
            message={t('phone.codeSent')}
            description={
              <Flex vertical gap={2} style={{ fontSize: 12.5 }}>
                {phoneInfo.code_type && <span>{t('phone.codeType', { type: phoneInfo.code_type })}</span>}
                {phoneInfo.code_length ? <span>{t('phone.codeLength', { n: phoneInfo.code_length })}</span> : null}
                {phoneInfo.timeout ? <span>{t('phone.timeout', { s: phoneInfo.timeout })}</span> : null}
                {phoneInfo.next_type && <span>{t('phone.nextType', { type: phoneInfo.next_type })}</span>}
              </Flex>
            }
          />
          <div>
            <Typography.Text>{t('phone.codeLabel')}</Typography.Text>
            <Input
              value={phoneCode}
              onChange={(event) => setPhoneCode(event.target.value)}
              onPressEnter={() => void submitPhoneCode()}
              placeholder={t('phone.codePlaceholder')}
              style={{ marginTop: 6 }}
              autoComplete="one-time-code"
            />
          </div>
          <Space wrap>
            <Button type="primary" loading={phoneBusy} onClick={() => void submitPhoneCode()}>
              {t('phone.submitCode')}
            </Button>
            <Button loading={phoneBusy} onClick={() => void resendPhoneCode()}>
              {t('phone.resend')}
            </Button>
            <Button onClick={() => void cancelPhone()}>{t('phone.cancel')}</Button>
          </Space>
        </Flex>
      )}
    </Flex>
  );

  const renderTdataTab = () => {
    const imported = tdResult?.imported || [];
    const skipped = tdResult?.skipped || [];
    const failed = tdResult?.failed || [];
    return (
      <Flex vertical gap={14}>
        <Typography.Text type="secondary">{t('tdata.desc')}</Typography.Text>
        {tdError && <Alert type="error" showIcon message={tdError} />}
        <Flex vertical gap={12} style={{ maxWidth: 640 }}>
          <div>
            <Typography.Text>{t('tdata.pathLabel')}</Typography.Text>
            <Input
              value={tdPath}
              onChange={(event) => setTdPath(event.target.value)}
              placeholder={t('tdata.pathPlaceholder')}
              style={{ marginTop: 6 }}
            />
          </div>
          <div>
            <Typography.Text>{t('tdata.passcodeLabel')}</Typography.Text>
            <Input.Password
              value={tdPasscode}
              onChange={(event) => setTdPasscode(event.target.value)}
              placeholder={t('tdata.passcodePlaceholder')}
              style={{ marginTop: 6 }}
              autoComplete="off"
            />
          </div>
          <div>
            <Typography.Text>{t('tdata.indexesLabel')}</Typography.Text>
            <Input
              value={tdIndexes}
              onChange={(event) => setTdIndexes(event.target.value)}
              placeholder={t('tdata.indexesPlaceholder')}
              style={{ marginTop: 6 }}
            />
            <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
              {t('tdata.indexesHint')}
            </Typography.Text>
          </div>
          <Flex align="center" gap={10}>
            <Switch checked={tdVerify} onChange={setTdVerify} />
            <span>{t('tdata.verifyLabel')}</span>
          </Flex>
          <Flex>
            <Button type="primary" icon={<FileInput size={15} />} loading={tdBusy} onClick={() => void submitTdata()}>
              {tdBusy ? t('tdata.importing') : t('tdata.submit')}
            </Button>
          </Flex>
        </Flex>
        {tdResult && (
          <Card size="small" title={t('tdata.resultTitle')}>
            <Flex gap={8} wrap style={{ marginBottom: 10 }}>
              <Tag>{t('tdata.found', { n: tdResult.accounts_found ?? 0 })}</Tag>
              <Tag color="green">{t('tdata.imported', { n: tdResult.imported_count ?? imported.length })}</Tag>
              <Tag color="orange">{t('tdata.skipped', { n: skipped.length })}</Tag>
              <Tag color="red">{t('tdata.failedCount', { n: failed.length })}</Tag>
            </Flex>
            {imported.length > 0 ? (
              <List
                size="small"
                dataSource={imported}
                rowKey={(item) => `import-${item.source_index ?? 'x'}-${item.account_index ?? 'x'}-${item.user_id ?? ''}`}
                renderItem={(item) => (
                  <List.Item>
                    <Flex gap={8} wrap align="center">
                      <Tag color="blue">{t('tdata.accountTag', { index: item.source_index ?? '?' })}</Tag>
                      <span>→ #{item.account_index ?? '?'}</span>
                      {item.user_id && <span className="mono">{item.user_id}</span>}
                      {item.verified ? <Tag color="green">{t('common:common.ok')}</Tag> : null}
                    </Flex>
                  </List.Item>
                )}
              />
            ) : (
              <Typography.Text type="secondary">{t('tdata.noImported')}</Typography.Text>
            )}
            {skipped.length > 0 && (
              <List
                size="small"
                dataSource={skipped}
                rowKey={(item) => `skip-${item.source_index ?? 'x'}-${item.existing_account_index ?? 'x'}-${item.user_id ?? ''}`}
                renderItem={(item) => (
                  <List.Item>
                    <Flex gap={8} wrap align="center">
                      <Tag color="orange">{t('tdata.accountTag', { index: item.source_index ?? '?' })}</Tag>
                      <span>{t('tdata.skippedDuplicate', { existing: item.existing_account_index ?? '?' })}</span>
                      {item.user_id && <span className="mono">{item.user_id}</span>}
                    </Flex>
                  </List.Item>
                )}
              />
            )}
            {failed.length > 0 && (
              <List
                size="small"
                dataSource={failed}
                rowKey={(item) => `fail-${item.source_index ?? 'x'}-${item.error ?? ''}`}
                renderItem={(item) => (
                  <List.Item>
                    <Flex gap={8} wrap align="center">
                      <Tag color="red">{t('tdata.accountTag', { index: item.source_index ?? '?' })}</Tag>
                      <span>{item.error || t('common:common.unknownError')}</span>
                    </Flex>
                  </List.Item>
                )}
              />
            )}
          </Card>
        )}
      </Flex>
    );
  };

  const renderPasskeyTab = () => (
    <Flex vertical gap={14}>
      <Typography.Text type="secondary">{t('passkey.desc')}</Typography.Text>
      {pkError && <Alert type="error" showIcon message={pkError} />}
      {pkStage === 'success' && renderSuccess(pkSuccess, resetPk, 'passkey')}
      {pkStage === 'password' &&
        renderPasswordBlock({
          hint: pkHint,
          value: pkPassword,
          onChange: setPkPassword,
          onSubmit: () => void submitPkPassword(),
          onCancel: () => void cancelPasskey(),
          busy: pkBusy,
          tKey: 'passkey',
        })}
      {(pkStage === 'idle' || pkStage === 'error' || pkStage === 'starting') && (
        <Flex vertical gap={12}>
          <Flex align="center" gap={10}>
            <Switch checked={pkPlatform} onChange={setPkPlatform} />
            <Flex vertical>
              <span>{t('passkey.platformLabel')}</span>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {t('passkey.platformHint')}
              </Typography.Text>
            </Flex>
          </Flex>
          <Flex>
            <Button
              type="primary"
              icon={<KeyRound size={15} />}
              loading={pkStage === 'starting'}
              onClick={() => void startPasskey()}
            >
              {pkStage === 'starting' ? t('passkey.starting') : t('passkey.start')}
            </Button>
          </Flex>
        </Flex>
      )}
      {pkStage === 'waiting' && (
        <Flex vertical gap={10}>
          <Flex align="center" gap={8}>
            <Spin size="small" />
            <Typography.Text>{t('passkey.waiting')}</Typography.Text>
          </Flex>
          <Flex>
            <Button danger onClick={() => void cancelPasskey()}>
              {t('passkey.cancel')}
            </Button>
          </Flex>
        </Flex>
      )}
      {pkStage === 'options' && pkOptions && (
        <Flex vertical gap={12} style={{ maxWidth: 560 }}>
          <Descriptions
            size="small"
            bordered
            column={1}
            title={t('passkey.optionsTitle')}
            items={[
              { key: 'rp', label: 'rp_id', children: pkOptions.rp_id || '—' },
              {
                key: 'challenge',
                label: 'challenge',
                children: <span style={{ wordBreak: 'break-all' }}>{pkOptions.challenge || '—'}</span>,
              },
              {
                key: 'timeout',
                label: 'timeout',
                children: pkOptions.timeout ? t('passkey.timeout', { s: Math.round(pkOptions.timeout / 1000) }) : '—',
              },
              {
                key: 'uv',
                label: 'user_verification',
                children: pkOptions.user_verification ? t('passkey.userVerification', { value: pkOptions.user_verification }) : '—',
              },
              {
                key: 'creds',
                label: 'allow_credentials',
                children: t('passkey.allowCredentials', { n: pkOptions.allow_credentials?.length ?? 0 }),
              },
            ]}
          />
          <Typography.Text strong>{t('passkey.assertionTitle')}</Typography.Text>
          <Input.TextArea
            rows={2}
            value={pkClientData}
            onChange={(event) => setPkClientData(event.target.value)}
            placeholder={t('passkey.clientDataLabel')}
          />
          <Input
            value={pkCredentialId}
            onChange={(event) => setPkCredentialId(event.target.value)}
            placeholder={t('passkey.credentialIdLabel')}
          />
          <Input
            value={pkAuthData}
            onChange={(event) => setPkAuthData(event.target.value)}
            placeholder={t('passkey.authenticatorDataLabel')}
          />
          <Input
            value={pkSignature}
            onChange={(event) => setPkSignature(event.target.value)}
            placeholder={t('passkey.signatureLabel')}
          />
          <Input
            value={pkUserHandle}
            onChange={(event) => setPkUserHandle(event.target.value)}
            placeholder={t('passkey.userHandlePlaceholder')}
          />
          <Space wrap>
            <Button type="primary" loading={pkBusy} onClick={() => void submitPkAssertion()}>
              {t('passkey.submitAssertion')}
            </Button>
            <Button onClick={() => void cancelPasskey()}>{t('passkey.cancel')}</Button>
          </Space>
        </Flex>
      )}
    </Flex>
  );

  return (
    <Flex vertical gap={14}>
      <Card
        title={
          <Flex align="center" gap={8}>
            <Users size={16} />
            {t('title')}
          </Flex>
        }
        extra={
          <Button icon={<RefreshCw size={14} />} loading={accountsLoading} onClick={() => void refreshAccounts()}>
            {t('refresh')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('subtitle')}
        </Typography.Paragraph>
        {accountsError && <Alert type="error" showIcon message={accountsError} style={{ marginBottom: 12 }} />}
        <Table<Account>
          rowKey={(account) => String(account.index)}
          size="small"
          pagination={false}
          loading={accountsLoading}
          dataSource={accounts}
          columns={accountColumns}
          scroll={{ x: 760 }}
          locale={{ emptyText: <Empty title={t('empty')} /> }}
        />
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <Clock size={16} />
            {t('ttl.title')}
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={ttlLoading}
            onClick={() => {
              void loadTtl(ttlAccountIndex);
              void loadAuthSettings(ttlAccountIndex);
            }}
          >
            {t('ttl.refresh')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('ttl.hint')}
        </Typography.Paragraph>
        <Flex gap={8} wrap align="center">
          <span>{t('ttl.accountLabel')}</span>
          <Select
            style={{ width: 220 }}
            value={ttlAccountIndex}
            onChange={(value) => setTtlAccountIndex(value)}
            options={accountOptions}
          />
          {ttlLoading && <Spin size="small" />}
          {ttlData && (
            <>
              <Tag color="blue">{t('ttl.daysTag', { days: ttlData.days })}</Tag>
              <Tag>{t('ttl.countTag', { n: ttlData.count })}</Tag>
            </>
          )}
        </Flex>
        {ttlError && <Alert type="error" showIcon message={ttlError} style={{ marginTop: 10 }} />}
        <Divider style={{ margin: '14px 0' }} />
        <Flex gap={8} wrap align="center">
          <span>{t('ttl.setLabel')}</span>
          <InputNumber
            min={1}
            max={365}
            precision={0}
            value={ttlDays}
            onChange={(value) => setTtlDays(typeof value === 'number' ? value : null)}
            style={{ width: 130 }}
            addonAfter={t('ttl.unit')}
          />
          {[7, 30, 90, 180, 365].map((days) => (
            <Button key={days} size="small" onClick={() => setTtlDays(days)}>
              {days}
            </Button>
          ))}
          <Button type="primary" icon={<Save size={14} />} loading={ttlSaving} onClick={() => void submitTtl()}>
            {t('ttl.save')}
          </Button>
        </Flex>
        <Typography.Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 6 }}>
          {t('ttl.setHint')}
        </Typography.Text>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <ShieldCheck size={16} />
            {t('authSettings.title')}
          </Flex>
        }
        extra={
          <Button
            size="small"
            icon={<RefreshCw size={13} />}
            loading={authSettingsLoading}
            onClick={() => void loadAuthSettings(ttlAccountIndex)}
          >
            {t('ttl.refresh')}
          </Button>
        }
      >
        <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
          {t('authSettings.hint')}
        </Typography.Paragraph>
        {authSettingsError && (
          <Alert type="error" showIcon message={authSettingsError} style={{ marginBottom: 10 }} />
        )}
        <Flex vertical gap={10}>
          <Flex align="center" gap={8}>
            <Switch
              checked={authSettings.calls_disabled}
              onChange={(checked) => setAuthSettings((prev) => ({ ...prev, calls_disabled: checked }))}
            />
            <span>{t('authSettings.callsDisabled')}</span>
          </Flex>
          <Flex align="center" gap={8}>
            <Switch
              checked={authSettings.encrypted_requests_disabled}
              onChange={(checked) =>
                setAuthSettings((prev) => ({ ...prev, encrypted_requests_disabled: checked }))
              }
            />
            <span>{t('authSettings.encryptedDisabled')}</span>
          </Flex>
          <Flex align="center" gap={8}>
            <Switch
              checked={authSettings.confirmed}
              onChange={(checked) => setAuthSettings((prev) => ({ ...prev, confirmed: checked }))}
            />
            <span>{t('authSettings.confirmed')}</span>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {t('authSettings.confirmedHint')}
          </Typography.Text>
          <Flex>
            <Button
              type="primary"
              icon={<Save size={14} />}
              loading={authSettingsSaving}
              disabled={!authSettingsLoaded}
              onClick={() => void saveAuthSettings()}
            >
              {t('authSettings.save')}
            </Button>
          </Flex>
        </Flex>
      </Card>

      <Card
        title={
          <Flex align="center" gap={8}>
            <UserPlus size={16} />
            {t('addTitle')}
          </Flex>
        }
      >
        <Alert type="info" showIcon message={t('addHint')} style={{ marginBottom: 12 }} />
        <Tabs
          activeKey={addTab}
          onChange={onAddTabChange}
          items={[
            { key: 'qr', label: t('tabs.qr'), children: renderQrTab() },
            { key: 'phone', label: t('tabs.phone'), children: renderPhoneTab() },
            { key: 'tdata', label: t('tabs.tdata'), children: renderTdataTab() },
            { key: 'passkey', label: t('tabs.passkey'), children: renderPasskeyTab() },
          ]}
        />
      </Card>
    </Flex>
  );
}
