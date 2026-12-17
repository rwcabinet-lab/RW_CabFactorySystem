import React, { forwardRef, useEffect, useRef, useState } from 'react';

const PASSTHROUGH_TYPES = new Set([
  'checkbox',
  'radio',
  'file',
  'color',
  'range',
  'hidden',
  'button',
  'submit',
  'reset',
]);

/**
 * 全域通用輸入框包裝元件：
 * - 文字／數字輸入框於輸入期間僅更新本地草稿，按下 Enter 才觸發 onChange 寫入正式狀態（支援中文輸入法組字防誤觸）。
 * - 按下 Esc 或未按 Enter 離開焦點時自動還原為原值。
 * - checkbox / radio / file / color / range 等非文字輸入類型維持即時觸發。
 */
export const EnterCommitInput = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { live?: boolean }
>(function EnterCommitInput(props, ref) {
  const {
    type = 'text',
    live = false,
    value,
    defaultValue,
    onChange,
    onFocus,
    onBlur,
    onKeyDown,
    className = '',
    ...rest
  } = props;

  const isPassthrough = live || PASSTHROUGH_TYPES.has(type) || value === undefined;
  const externalStr = String(value ?? '');

  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState(externalStr);
  const cancelledRef = useRef(false);

  const commitDraft = (el: HTMLInputElement) => {
    if (onChange && draft !== externalStr) {
      const targetProxy = Object.create(el) as HTMLInputElement;
      Object.defineProperty(targetProxy, 'value', { value: draft, writable: false });
      Object.defineProperty(targetProxy, 'valueAsNumber', {
        value: Number(draft),
        writable: false,
      });
      const syntheticEvent = {
        target: targetProxy,
        currentTarget: targetProxy,
      } as unknown as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }
  };

  useEffect(() => {
    if (!isFocused) {
      setDraft(externalStr);
    }
  }, [externalStr, isFocused]);

  if (isPassthrough) {
    return (
      <input
        ref={ref}
        type={type}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        className={className}
        {...rest}
      />
    );
  }

  const isDirtyDraft = isFocused && draft !== externalStr;

  return (
    <input
      ref={ref}
      type={type}
      value={isFocused ? draft : externalStr}
      onFocus={(e) => {
        cancelledRef.current = false;
        setIsFocused(true);
        setDraft(externalStr);
        onFocus?.(e);
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commitDraft(e.currentTarget);
          setIsFocused(false);
          e.currentTarget.blur();
          return;
        }
        if (e.key === 'Escape') {
          cancelledRef.current = true;
          setDraft(externalStr);
          setIsFocused(false);
          e.currentTarget.blur();
          return;
        }
        onKeyDown?.(e);
      }}
      onBlur={(e) => {
        if (!cancelledRef.current) {
          commitDraft(e.currentTarget);
        }
        cancelledRef.current = false;
        setIsFocused(false);
        onBlur?.(e);
      }}
      className={`${className} ${isDirtyDraft ? 'ring-1 ring-amber-400/80' : ''}`.trim()}
      {...rest}
    />
  );
});
