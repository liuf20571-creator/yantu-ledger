/** 面向用户的字段级校验错误。独立成文件，供各核心模块共享而不产生循环依赖。 */
export class ValidationError extends Error {
  constructor(errors) {
    const messages = Object.values(errors || {}).filter(Boolean);
    super(messages[0] || '输入有误');
    this.name = 'ValidationError';
    this.errors = errors || {};
  }
}
